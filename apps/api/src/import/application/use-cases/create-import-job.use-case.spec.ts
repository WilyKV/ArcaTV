import { describe, expect, it, jest } from '@jest/globals';

import { detectSourceFormat } from '../../domain/parsing/source-format.js';
import { ARCHIVE_READER, type ArchiveReaderPort, type ArchiveRow } from '../ports/archive-reader.port.js';
import { FILE_HASHER, type FileHasherPort } from '../ports/file-hasher.port.js';
import {
  IMPORT_JOB_REPOSITORY,
  type ImportJobRecord,
  type ImportJobRepositoryPort,
} from '../ports/import-job-repository.port.js';
import {
  IMPORT_RECORD_REPOSITORY,
  type ImportRecordRepositoryPort,
} from '../ports/import-record-repository.port.js';
import { CreateImportJobUseCase } from './create-import-job.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure use-case unit test with mocked ports — no network, no zip, no Prisma.
 * Backs the first step of Module M1's GDPR import pipeline (tranche T-b
 * core): turning an already-readable archive into a persisted `ImportJob` +
 * its raw `ImportRecord` rows, idempotent by SHA-256 file checksum. Real ZIP
 * reading is `ArchiveReaderPort`'s job, wired to a real implementation in
 * tranche T-b2 — this use-case only ever talks to the port.
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   // apps/api/src/import/application/ports/file-hasher.port.ts
 *   export interface FileHasherPort {
 *     sha256(data: Buffer): string;
 *   }
 *   export const FILE_HASHER = Symbol('FILE_HASHER');
 *
 *   // apps/api/src/import/application/ports/archive-reader.port.ts
 *   export interface ArchiveRow {
 *     fileTag: string;
 *     rowNumber: number;
 *     columns: Record<string, string>;
 *   }
 *   export interface ArchiveReaderPort {
 *     entryNames(zip: Buffer): string[];
 *     readRelevantRows(zip: Buffer): Promise<ArchiveRow[]>;
 *   }
 *   export const ARCHIVE_READER = Symbol('ARCHIVE_READER');
 *
 *   // ---------------------------------------------------------------------
 *   // T-b2 DESIGN DECISION (resolves the buffer wiring): `ArchiveReaderPort`
 *   // is STATELESS — both methods take the archive's raw bytes as an
 *   // explicit `zip: Buffer` argument instead of the reader holding a
 *   // buffer as instance state. `CreateImportJobUseCase.execute` therefore
 *   // calls `archiveReader.entryNames(input.fileBuffer)` and
 *   // `archiveReader.readRelevantRows(input.fileBuffer)` — the SAME
 *   // `fileBuffer` that was hashed by `fileHasher.sha256`, never a second
 *   // copy/re-read of anything. This is what makes `ZipArchiveReader`
 *   // (infrastructure/zip-archive.reader.ts, tranche T-b2) trivially
 *   // stateless and reusable across requests.
 *   // ---------------------------------------------------------------------
 *
 *   // apps/api/src/import/application/ports/import-job-repository.port.ts
 *   export interface ImportJobRecord {
 *     id: string;
 *     userId: string;
 *     status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'FAILED';
 *     sourceFormat: string | null;
 *     fileName: string | null;
 *     fileChecksum: string | null;
 *     totalRecords: number | null;
 *     processedRecords: number;
 *     unresolvedRecords: number;
 *     startedAt: string | null;
 *     completedAt: string | null;
 *     createdAt: string;
 *   }
 *   export interface ImportJobRepositoryPort {
 *     findByChecksum(userId: string, checksum: string): Promise<ImportJobRecord | null>;
 *     create(input: {
 *       userId: string;
 *       status: ImportJobRecord['status'];
 *       sourceFormat: string;
 *       fileName: string;
 *       fileChecksum: string;
 *       totalRecords: number;
 *     }): Promise<ImportJobRecord>;
 *     findById(jobId: string, userId: string): Promise<ImportJobRecord | null>;
 *     findAllByUser(userId: string): Promise<ImportJobRecord[]>;
 *   }
 *   export const IMPORT_JOB_REPOSITORY = Symbol('IMPORT_JOB_REPOSITORY');
 *
 *   // apps/api/src/import/application/ports/import-record-repository.port.ts
 *   export interface ImportRecordRepositoryPort {
 *     createManyRaw(
 *       jobId: string,
 *       records: Array<{ rowNumber: number; rawPayload: unknown }>,
 *     ): Promise<void>;
 *   }
 *   export const IMPORT_RECORD_REPOSITORY = Symbol('IMPORT_RECORD_REPOSITORY');
 *
 *   // apps/api/src/import/application/use-cases/create-import-job.use-case.ts
 *   class CreateImportJobUseCase {
 *     constructor(deps: {
 *       fileHasher: FileHasherPort;
 *       archiveReader: ArchiveReaderPort;
 *       jobRepository: ImportJobRepositoryPort;
 *       recordRepository: ImportRecordRepositoryPort;
 *     });
 *     execute(input: { userId: string; fileName: string; fileBuffer: Buffer }): Promise<ImportJobRecord>;
 *   }
 *
 * Behavior:
 *   - `checksum = fileHasher.sha256(fileBuffer)`, then
 *     `jobRepository.findByChecksum(userId, checksum)` is consulted BEFORE
 *     touching the archive reader at all.
 *   - If a job already exists for (userId, checksum) — in ANY status
 *     (PENDING/PROCESSING mid-flight, or a terminal COMPLETED /
 *     COMPLETED_WITH_ERRORS / FAILED) — it is returned AS-IS. `create()`,
 *     `createManyRaw()`, `archiveReader.entryNames(fileBuffer)` and
 *     `archiveReader.readRelevantRows(fileBuffer)` are ALL skipped entirely:
 *     re-uploading the same file is a true no-op, never a partial re-read.
 *   - Otherwise: `sourceFormat = detectSourceFormat(archiveReader.entryNames(fileBuffer))`,
 *     `rows = await archiveReader.readRelevantRows(fileBuffer)` (both calls
 *     given the EXACT SAME `fileBuffer` from `execute()`'s input — see the
 *     T-b2 design-decision note above), a new `ImportJob` is created with
 *     `status: 'PENDING'`, `totalRecords: rows.length`, then every row is
 *     persisted via
 *     `recordRepository.createManyRaw(job.id, rows.map(r => ({ rowNumber: r.rowNumber, rawPayload: { fileTag: r.fileTag, columns: r.columns } })))`.
 *   - `userId` always comes from the `execute()` input parameter (set by the
 *     controller from `@CurrentUser()`), never from anything inside the
 *     archive.
 * ============================================================================
 */

const USER_ID = 'user-1';
const CHECKSUM = 'sha256-checksum-abc123';
const FILE_NAME = 'tvtime-export.zip';
const FILE_BUFFER = Buffer.from('fake-zip-bytes-not-really-a-zip');

const NOW = '2026-07-09T10:00:00.000Z';

function buildJobRecord(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: 'import-job-1',
    userId: USER_ID,
    status: 'PENDING',
    sourceFormat: 'v2-consolidated',
    fileName: FILE_NAME,
    fileChecksum: CHECKSUM,
    totalRecords: 3,
    processedRecords: 0,
    unresolvedRecords: 0,
    startedAt: null,
    completedAt: null,
    createdAt: NOW,
    ...overrides,
  };
}

const DEFAULT_ENTRY_NAMES = ['tracking-prod-records-v2.csv'];
const DEFAULT_ROWS: ArchiveRow[] = [
  { fileTag: 'tracking-v2', rowNumber: 1, columns: { series_name: 'Breaking Bad', episode_number: '1' } },
  { fileTag: 'tracking-v2', rowNumber: 2, columns: { series_name: 'The Wire', episode_number: '3' } },
  { fileTag: 'tracking-v2', rowNumber: 3, columns: { series_name: 'Fargo', episode_number: '5' } },
];

function createDeps(options: { entryNames?: string[]; rows?: ArchiveRow[] } = {}) {
  const entryNames = options.entryNames ?? DEFAULT_ENTRY_NAMES;
  const rows = options.rows ?? DEFAULT_ROWS;

  const fileHasher = {
    sha256: jest.fn<FileHasherPort['sha256']>((_data: Buffer) => CHECKSUM),
  };
  const archiveReader = {
    // T-b2: ArchiveReaderPort is stateless — both methods take the archive
    // buffer explicitly (see the design-decision note at the top of this
    // file). The mock implementations below intentionally ignore the
    // argument's VALUE (fixtures are configured via `options` instead) but
    // still declare the parameter so the mock's call history records
    // exactly what buffer `CreateImportJobUseCase` passed in — asserted on
    // by the "reads the archive using the exact same file buffer" test below.
    entryNames: jest.fn<ArchiveReaderPort['entryNames']>((_zip: Buffer) => entryNames),
    readRelevantRows: jest.fn<ArchiveReaderPort['readRelevantRows']>((_zip: Buffer) => Promise.resolve(rows)),
  };
  const jobRepository = {
    findByChecksum: jest.fn<ImportJobRepositoryPort['findByChecksum']>(
      (_userId: string, _checksum: string) => Promise.resolve(null),
    ),
    create: jest.fn<ImportJobRepositoryPort['create']>((input) =>
      Promise.resolve(
        buildJobRecord({
          userId: input.userId,
          sourceFormat: input.sourceFormat,
          fileName: input.fileName,
          fileChecksum: input.fileChecksum,
          totalRecords: input.totalRecords,
          status: input.status,
        }),
      ),
    ),
    findById: jest.fn<ImportJobRepositoryPort['findById']>((_jobId: string, _userId: string) =>
      Promise.resolve(null),
    ),
    findAllByUser: jest.fn<ImportJobRepositoryPort['findAllByUser']>((_userId: string) =>
      Promise.resolve([]),
    ),
  };
  const recordRepository = {
    createManyRaw: jest.fn<ImportRecordRepositoryPort['createManyRaw']>(
      (_jobId: string, _records: Array<{ rowNumber: number; rawPayload: unknown }>) =>
        Promise.resolve(undefined),
    ),
  };

  return { fileHasher, archiveReader, jobRepository, recordRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): CreateImportJobUseCase {
  return new CreateImportJobUseCase(deps);
}

describe('CreateImportJobUseCase', () => {
  describe('a brand-new file (no ImportJob exists yet for this checksum)', () => {
    it('computes the checksum from the exact file buffer supplied', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.fileHasher.sha256).toHaveBeenCalledWith(FILE_BUFFER);
      expect(deps.fileHasher.sha256).toHaveBeenCalledTimes(1);
    });

    it('reads the archive using the EXACT SAME file buffer supplied to execute() — ArchiveReaderPort is stateless (T-b2)', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.archiveReader.entryNames).toHaveBeenCalledWith(FILE_BUFFER);
      expect(deps.archiveReader.entryNames).toHaveBeenCalledTimes(1);
      expect(deps.archiveReader.readRelevantRows).toHaveBeenCalledWith(FILE_BUFFER);
      expect(deps.archiveReader.readRelevantRows).toHaveBeenCalledTimes(1);
    });

    it('consults jobRepository.findByChecksum with (userId, checksum) before creating anything', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.findByChecksum).toHaveBeenCalledWith(USER_ID, CHECKSUM);
    });

    it('creates a new ImportJob with status PENDING, the detected sourceFormat, fileName and checksum', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: USER_ID,
          status: 'PENDING',
          sourceFormat: 'v2-consolidated',
          fileName: FILE_NAME,
          fileChecksum: CHECKSUM,
        }),
      );
    });

    it('sets totalRecords to the exact number of rows read from the archive', async () => {
      const deps = createDeps({ rows: DEFAULT_ROWS });
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ totalRecords: 3 }),
      );
    });

    it('persists every parsed row as a raw ImportRecord, tagged with fileTag/columns/rowNumber, once the job exists', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      const [row1, row2, row3] = DEFAULT_ROWS;
      if (row1 === undefined || row2 === undefined || row3 === undefined) {
        throw new Error('fixture invariant: DEFAULT_ROWS must contain exactly 3 rows');
      }

      expect(deps.recordRepository.createManyRaw).toHaveBeenCalledWith(result.id, [
        { rowNumber: 1, rawPayload: { fileTag: 'tracking-v2', columns: row1.columns } },
        { rowNumber: 2, rawPayload: { fileTag: 'tracking-v2', columns: row2.columns } },
        { rowNumber: 3, rawPayload: { fileTag: 'tracking-v2', columns: row3.columns } },
      ]);
    });

    it('returns the freshly created ImportJob', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(result.status).toBe('PENDING');
      expect(result.fileChecksum).toBe(CHECKSUM);
    });

    it('derives sourceFormat "legacy" from a legacy-only file set', async () => {
      const deps = createDeps({ entryNames: ['tracking-prod-records.csv'] });
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ sourceFormat: 'legacy' }),
      );
    });

    it('derives sourceFormat "unknown" when neither known file is present, matching the real detectSourceFormat policy', async () => {
      const entryNames = ['some-other-export.csv'];
      const deps = createDeps({ entryNames });
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(detectSourceFormat(entryNames)).toBe('unknown');
      expect(deps.jobRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ sourceFormat: 'unknown' }),
      );
    });

    it('handles an archive that yields zero relevant rows (totalRecords 0, createManyRaw called with an empty array)', async () => {
      const deps = createDeps({ rows: [] });
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ totalRecords: 0 }),
      );
      expect(deps.recordRepository.createManyRaw).toHaveBeenCalledWith(result.id, []);
    });

    it('never derives userId from anything in the archive — it is always the execute() input verbatim', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: 'a-completely-different-user', fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.findByChecksum).toHaveBeenCalledWith(
        'a-completely-different-user',
        CHECKSUM,
      );
      expect(deps.jobRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'a-completely-different-user' }),
      );
    });
  });

  describe('idempotence — a job already exists for this (userId, checksum) pair', () => {
    it('returns the EXISTING job as-is when it is already COMPLETED, and never creates a new one', async () => {
      const deps = createDeps();
      const existing = buildJobRecord({
        id: 'existing-job',
        status: 'COMPLETED',
        processedRecords: 3,
        completedAt: NOW,
      });
      deps.jobRepository.findByChecksum.mockResolvedValue(existing);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(result).toEqual(existing);
      expect(deps.jobRepository.create).not.toHaveBeenCalled();
      expect(deps.recordRepository.createManyRaw).not.toHaveBeenCalled();
    });

    it('never reads the archive at all when the checksum already resolves to a COMPLETED job', async () => {
      const deps = createDeps();
      deps.jobRepository.findByChecksum.mockResolvedValue(buildJobRecord({ status: 'COMPLETED' }));
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.archiveReader.entryNames).not.toHaveBeenCalled();
      expect(deps.archiveReader.readRelevantRows).not.toHaveBeenCalled();
    });

    it('returns the EXISTING job as-is when it is still PROCESSING (resumption is handled elsewhere, not by re-ingesting), and never creates a new one', async () => {
      const deps = createDeps();
      const existing = buildJobRecord({ id: 'existing-job-processing', status: 'PROCESSING' });
      deps.jobRepository.findByChecksum.mockResolvedValue(existing);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(result).toEqual(existing);
      expect(deps.jobRepository.create).not.toHaveBeenCalled();
      expect(deps.recordRepository.createManyRaw).not.toHaveBeenCalled();
    });

    it('returns the EXISTING job as-is when it is still PENDING, and never creates a new one', async () => {
      const deps = createDeps();
      const existing = buildJobRecord({ id: 'existing-job-pending', status: 'PENDING' });
      deps.jobRepository.findByChecksum.mockResolvedValue(existing);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(result).toEqual(existing);
      expect(deps.jobRepository.create).not.toHaveBeenCalled();
    });

    it('returns the EXISTING job as-is when a prior run FAILED (re-upload is still a no-op, not a retry)', async () => {
      const deps = createDeps();
      const existing = buildJobRecord({ id: 'existing-job-failed', status: 'FAILED' });
      deps.jobRepository.findByChecksum.mockResolvedValue(existing);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(result).toEqual(existing);
      expect(deps.jobRepository.create).not.toHaveBeenCalled();
      expect(deps.recordRepository.createManyRaw).not.toHaveBeenCalled();
    });

    it('still checks the checksum (and thus still hashes the buffer) even though nothing else happens afterwards', async () => {
      const deps = createDeps();
      deps.jobRepository.findByChecksum.mockResolvedValue(buildJobRecord({ status: 'COMPLETED' }));
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.fileHasher.sha256).toHaveBeenCalledWith(FILE_BUFFER);
    });
  });

  describe('DI tokens (application/ports)', () => {
    it('exposes distinct, defined Symbol tokens for each of the four ports', () => {
      const tokens = [FILE_HASHER, ARCHIVE_READER, IMPORT_JOB_REPOSITORY, IMPORT_RECORD_REPOSITORY];

      tokens.forEach((token) => {
        expect(typeof token).toBe('symbol');
      });
      expect(new Set(tokens).size).toBe(tokens.length);
    });
  });
});

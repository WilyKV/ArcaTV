import { describe, expect, it, jest } from '@jest/globals';

import { detectSourceFormat } from '../../domain/parsing/source-format.js';
import { ARCHIVE_READER, type ArchiveReaderPort, type ArchiveRow } from '../ports/archive-reader.port.js';
import { FILE_HASHER, type FileHasherPort } from '../ports/file-hasher.port.js';
import {
  IMPORT_JOB_REPOSITORY,
  type ImportJobRecord,
  type ImportJobRepositoryPort,
} from '../ports/import-job-repository.port.js';
import { IMPORT_RECORD_REPOSITORY } from '../ports/import-record-repository.port.js';
import { CreateImportJobUseCase } from './create-import-job.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure use-case unit test with mocked ports — no network, no zip, no Prisma.
 * Backs the first step of Module M1's GDPR import pipeline (tranche T-b
 * core): turning an already-readable archive into a persisted `ImportJob` +
 * its raw `ImportRecord` rows, idempotent by SHA-256 file checksum. Real ZIP
 * reading is `ArchiveReaderPort`'s job — this use-case only ever talks to the
 * port.
 *
 * ----------------------------------------------------------------------------
 * T-b RELIABILITY FIX — ATOMIC job + records creation (this Red slice)
 * ----------------------------------------------------------------------------
 * PRIORITY #1 (import reliability, ADR-0010) BUG being closed here:
 *
 *   The previous flow created the `ImportJob` and inserted its `ImportRecord`
 *   rows in TWO SEPARATE, NON-transactional repository calls:
 *       const job = await jobRepository.create({ ... });          // write #1
 *       await recordRepository.createManyRaw(job.id, rows);        // write #2
 *   If write #2 failed (e.g. a transient DB error) AFTER write #1 committed,
 *   the job was left ORPHANED: committed, 0 records, but with its
 *   `fileChecksum` already persisted. Worse, the checksum-based idempotence
 *   guard (`findByChecksum`) would then return that orphan on EVERY re-upload
 *   of the same file — so the user could NEVER import that file again. A true
 *   data-loss / lockout bug.
 *
 * THE FIX (design decision this spec pins down):
 *
 *   Introduce ONE atomic repository method on `ImportJobRepositoryPort` that
 *   creates the job AND its records inside a SINGLE Prisma interactive
 *   transaction — if the record insert fails, the job is NOT persisted (so no
 *   checksum is registered → re-upload stays possible):
 *
 *       createWithRecords(
 *         input: CreateImportJobInput,               // the EXACT shape `create` took:
 *                                                    //   { userId; status; sourceFormat;
 *                                                    //     fileName; fileChecksum; totalRecords }
 *         records: Array<{ rowNumber: number; rawPayload: unknown }>,
 *       ): Promise<ImportJobRecord>;
 *
 *   Expected Green implementation (infrastructure/prisma-import.repository.ts):
 *
 *       async createWithRecords(input, records) {
 *         return this.prisma.$transaction(async (tx) => {
 *           const job = await tx.importJob.create({ data: {
 *             userId: input.userId, status: input.status,
 *             sourceFormat: input.sourceFormat, fileName: input.fileName,
 *             fileChecksum: input.fileChecksum, totalRecords: input.totalRecords,
 *           }});
 *           if (records.length > 0) {
 *             await tx.importRecord.createMany({ data: records.map((r) => ({
 *               importJobId: job.id, rowNumber: r.rowNumber,
 *               rawPayload: r.rawPayload as Prisma.InputJsonValue, status: 'PENDING',
 *             }))});
 *           }
 *           return toImportJobRecord(job);
 *         });
 *       }
 *
 *   The use-case NO LONGER ORCHESTRATES TWO WRITES. `CreateImportJobDeps`
 *   drops `recordRepository` entirely and narrows `jobRepository` to
 *   `Pick<ImportJobRepositoryPort, 'findByChecksum' | 'createWithRecords'>`.
 *   `createFromArchive` calls `jobRepository.createWithRecords(jobInput,
 *   records)` — exactly ONE persistence call on the happy path.
 *
 *   WIRING (import.module.ts, Green): the `CreateImportJobUseCase` factory
 *   must drop the now-invalid `recordRepository: repository` property from the
 *   deps object literal (excess-property check) and keep only
 *   `jobRepository: repository` (the single `PrismaImportRepository` instance
 *   still implements the atomic method).
 *
 *   `recordRepository.createManyRaw` is NOT deleted — it stays on
 *   `ImportRecordRepositoryPort`/`PrismaImportRepository` and keeps its own
 *   integration coverage; it is simply no longer part of the CREATE flow. It
 *   is now orphaned as far as production callers go (only its integration
 *   tests exercise it) — leaving it in place is intentional and low-risk;
 *   removing it is a separate cleanup decision, out of scope for this
 *   reliability fix.
 * ----------------------------------------------------------------------------
 *
 * Behavior (unchanged parts):
 *   - `checksum = fileHasher.sha256(fileBuffer)`, then
 *     `jobRepository.findByChecksum(userId, checksum)` is consulted BEFORE
 *     touching the archive reader at all.
 *   - If a job already exists for (userId, checksum) — in ANY status — it is
 *     returned AS-IS. `createWithRecords()`,
 *     `archiveReader.entryNames(fileBuffer)` and
 *     `archiveReader.readRelevantRows(fileBuffer)` are ALL skipped entirely:
 *     re-uploading the same file is a true no-op.
 *   - Otherwise:
 *     `sourceFormat = detectSourceFormat(archiveReader.entryNames(fileBuffer))`,
 *     `rows = await archiveReader.readRelevantRows(fileBuffer)`, then ONE
 *     atomic `jobRepository.createWithRecords(jobInput, records)` call
 *     persists the PENDING job together with every parsed row
 *     (`records = rows.map(r => ({ rowNumber: r.rowNumber, rawPayload: { fileTag: r.fileTag, columns: r.columns } }))`).
 *   - `userId` always comes from the `execute()` input parameter (set by the
 *     controller from `@CurrentUser()`), never from anything in the archive.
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

/** The raw-record array the use-case must hand to `createWithRecords` for DEFAULT_ROWS. */
const DEFAULT_EXPECTED_RECORDS = DEFAULT_ROWS.map((row) => ({
  rowNumber: row.rowNumber,
  rawPayload: { fileTag: row.fileTag, columns: row.columns },
}));

function createDeps(options: { entryNames?: string[]; rows?: ArchiveRow[] } = {}) {
  const entryNames = options.entryNames ?? DEFAULT_ENTRY_NAMES;
  const rows = options.rows ?? DEFAULT_ROWS;

  const fileHasher = {
    sha256: jest.fn<FileHasherPort['sha256']>((_data: Buffer) => CHECKSUM),
  };
  const archiveReader = {
    // T-b2: ArchiveReaderPort is stateless — both methods take the archive
    // buffer explicitly. The mocks ignore the argument's VALUE (fixtures come
    // from `options`) but still declare the parameter so the call history
    // records exactly which buffer the use-case passed in.
    entryNames: jest.fn<ArchiveReaderPort['entryNames']>((_zip: Buffer) => entryNames),
    readRelevantRows: jest.fn<ArchiveReaderPort['readRelevantRows']>((_zip: Buffer) => Promise.resolve(rows)),
  };
  // T-b RELIABILITY FIX: a SINGLE atomic write replaces the old
  // `create` + `createManyRaw` pair. The mock returns a job built from the
  // supplied `input` — the second `records` argument is asserted on directly
  // by the tests, so the mock intentionally ignores its value here.
  const jobRepository = {
    findByChecksum: jest.fn<ImportJobRepositoryPort['findByChecksum']>(
      (_userId: string, _checksum: string) => Promise.resolve(null),
    ),
    createWithRecords: jest.fn<ImportJobRepositoryPort['createWithRecords']>((input, _records) =>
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
  };

  return { fileHasher, archiveReader, jobRepository };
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

    it('persists the job and its records through a SINGLE atomic createWithRecords call — never two separate writes (T-b reliability fix)', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      // Exactly one persistence call: the whole point of the fix is that the
      // use-case no longer orchestrates a `create` write followed by a
      // separate `createManyRaw` write (which could leave an orphan job).
      expect(deps.jobRepository.createWithRecords).toHaveBeenCalledTimes(1);
    });

    it('calls createWithRecords with the job input (PENDING, detected sourceFormat, fileName, checksum, userId) as its first argument', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.createWithRecords).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: USER_ID,
          status: 'PENDING',
          sourceFormat: 'v2-consolidated',
          fileName: FILE_NAME,
          fileChecksum: CHECKSUM,
        }),
        expect.anything(),
      );
    });

    it('sets totalRecords in the job input to the exact number of rows read from the archive', async () => {
      const deps = createDeps({ rows: DEFAULT_ROWS });
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.createWithRecords).toHaveBeenCalledWith(
        expect.objectContaining({ totalRecords: 3 }),
        expect.anything(),
      );
    });

    it('passes every parsed row as a raw record (rowNumber + rawPayload {fileTag, columns}) in the SAME atomic call as the job', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.createWithRecords).toHaveBeenCalledWith(
        expect.objectContaining({ totalRecords: 3 }),
        DEFAULT_EXPECTED_RECORDS,
      );
    });

    it('returns the ImportJob produced by createWithRecords', async () => {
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

      expect(deps.jobRepository.createWithRecords).toHaveBeenCalledWith(
        expect.objectContaining({ sourceFormat: 'legacy' }),
        expect.anything(),
      );
    });

    it('derives sourceFormat "unknown" when neither known file is present, matching the real detectSourceFormat policy', async () => {
      const entryNames = ['some-other-export.csv'];
      const deps = createDeps({ entryNames });
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(detectSourceFormat(entryNames)).toBe('unknown');
      expect(deps.jobRepository.createWithRecords).toHaveBeenCalledWith(
        expect.objectContaining({ sourceFormat: 'unknown' }),
        expect.anything(),
      );
    });

    it('handles an archive that yields zero relevant rows (totalRecords 0, createWithRecords called with an empty records array)', async () => {
      const deps = createDeps({ rows: [] });
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.createWithRecords).toHaveBeenCalledWith(
        expect.objectContaining({ totalRecords: 0 }),
        [],
      );
    });

    it('never derives userId from anything in the archive — it is always the execute() input verbatim', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: 'a-completely-different-user', fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(deps.jobRepository.findByChecksum).toHaveBeenCalledWith(
        'a-completely-different-user',
        CHECKSUM,
      );
      expect(deps.jobRepository.createWithRecords).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'a-completely-different-user' }),
        expect.anything(),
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
      expect(deps.jobRepository.createWithRecords).not.toHaveBeenCalled();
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
      expect(deps.jobRepository.createWithRecords).not.toHaveBeenCalled();
    });

    it('returns the EXISTING job as-is when it is still PENDING, and never creates a new one', async () => {
      const deps = createDeps();
      const existing = buildJobRecord({ id: 'existing-job-pending', status: 'PENDING' });
      deps.jobRepository.findByChecksum.mockResolvedValue(existing);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(result).toEqual(existing);
      expect(deps.jobRepository.createWithRecords).not.toHaveBeenCalled();
    });

    it('returns the EXISTING job as-is when a prior run FAILED (re-upload is still a no-op, not a retry)', async () => {
      const deps = createDeps();
      const existing = buildJobRecord({ id: 'existing-job-failed', status: 'FAILED' });
      deps.jobRepository.findByChecksum.mockResolvedValue(existing);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, fileName: FILE_NAME, fileBuffer: FILE_BUFFER });

      expect(result).toEqual(existing);
      expect(deps.jobRepository.createWithRecords).not.toHaveBeenCalled();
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

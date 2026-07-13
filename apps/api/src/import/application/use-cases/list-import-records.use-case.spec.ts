import { describe, expect, it, jest } from '@jest/globals';

import { ImportJobNotFoundError } from '../../domain/errors.js';
import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import type { ImportRecordRepositoryPort, ImportRecordRow } from '../ports/import-record-repository.port.js';
import { ListImportRecordsUseCase } from './list-import-records.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (Feature B — T-h1: VOIR unresolved rows)
 * ============================================================================
 * NEW use-case:
 *
 *   // apps/api/src/import/application/use-cases/list-import-records.use-case.ts
 *   export interface ListImportRecordsDeps {
 *     jobRepository: Pick<ImportJobRepositoryPort, 'findById'>;
 *     recordRepository: Pick<ImportRecordRepositoryPort, 'findByJobAndStatus'>;
 *   }
 *   export interface ListImportRecordsInput {
 *     jobId: string;
 *     userId: string;
 *     status: ImportRecordStatus;   // caller (controller) supplies the already
 *                                   // validated/defaulted 'UNRESOLVED' | 'IGNORED'
 *     afterId?: string;             // keyset cursor
 *     take: number;                 // already defaulted/bounded by the query DTO
 *   }
 *   export interface ListImportRecordItem {
 *     id: string;
 *     rowNumber: number | null;
 *     resolutionNote: string | null;
 *     fileTag: string;
 *   }
 *   export interface ListImportRecordsResult {
 *     items: ListImportRecordItem[];
 *     nextCursor: string | null;
 *   }
 *   export class ListImportRecordsUseCase {
 *     constructor(deps: ListImportRecordsDeps);
 *     execute(input: ListImportRecordsInput): Promise<ListImportRecordsResult>;
 *   }
 *
 * BEHAVIOR:
 *   1. `job = await jobRepository.findById(jobId, userId)` FIRST — if `null`
 *      (unknown OR another user's job), throw `ImportJobNotFoundError` (404,
 *      anti-enumeration, ADR-0009). This is the ONLY isolation gate; the
 *      record repository is then scoped by jobId alone (same contract as
 *      ProcessImportJobUseCase — see import-record-repository.port.ts).
 *   2. `rows = await recordRepository.findByJobAndStatus(jobId, status, { afterId, take })`.
 *      `afterId` is passed through only when defined (omit the key otherwise
 *      is fine too — the port treats `afterId: undefined` as "no cursor").
 *   3. Project each `ImportRecordRow` into the wire item:
 *        { id, rowNumber, resolutionNote, fileTag: <rawPayload.fileTag> }.
 *      `resolutionNote` is a NEW ADDITIVE field on `ImportRecordRow` (see the
 *      import-repositories.integration-spec.ts addendum). `fileTag` is read
 *      out of `rawPayload.fileTag`; when `rawPayload` is not an object or
 *      `fileTag` is not a string, fall back to '' (empty string) so the
 *      already-`.strict()` `importRecordSchema` still parses — a record with
 *      a malformed payload is a data-quality artefact, never a 500.
 *   4. `nextCursor`: when the page is FULL (`items.length === take`), the id
 *      of the LAST item (the client passes it back as `afterId`); otherwise
 *      `null` (last page). Never emit a cursor on a short/empty page.
 * ============================================================================
 */

const JOB_ID = '018f5e3a-6001-7000-9000-000000000001';
const USER_ID = 'user-1';
const TRACKING_V2_TAG = 'tracking-prod-records-v2.csv';

function buildJobRecord(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: JOB_ID,
    userId: USER_ID,
    status: 'COMPLETED_WITH_ERRORS',
    sourceFormat: 'v2-consolidated',
    fileName: 'tvtime-export.zip',
    fileChecksum: 'sha256-checksum-abc123',
    totalRecords: 3,
    processedRecords: 2,
    unresolvedRecords: 1,
    startedAt: '2026-07-09T10:00:00.000Z',
    completedAt: '2026-07-09T10:00:05.000Z',
    createdAt: '2026-07-09T09:59:58.000Z',
    ...overrides,
  };
}

function buildRow(overrides: Partial<ImportRecordRow> = {}): ImportRecordRow {
  return {
    id: '018f5e3a-6001-7000-9000-0000000000a1',
    rowNumber: 1,
    rawPayload: { fileTag: TRACKING_V2_TAG, columns: { series_name: 'Fargo' } },
    createdAt: '2026-07-09T09:59:58.000Z',
    resolutionNote: 'No TMDB match for tvdbId 9999',
    ...overrides,
  };
}

function createDeps(job: ImportJobRecord | null, rows: ImportRecordRow[] = []) {
  const jobRepository = {
    findById: jest.fn<ImportJobRepositoryPort['findById']>(() => Promise.resolve(job)),
  };
  const recordRepository = {
    findByJobAndStatus: jest.fn<ImportRecordRepositoryPort['findByJobAndStatus']>(() => Promise.resolve(rows)),
  };
  return { jobRepository, recordRepository };
}

describe('ListImportRecordsUseCase', () => {
  it('resolves the job for its owner FIRST via findById(jobId, userId), in that order', async () => {
    const deps = createDeps(buildJobRecord(), []);
    const useCase = new ListImportRecordsUseCase(deps);

    await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(deps.jobRepository.findById).toHaveBeenCalledWith(JOB_ID, USER_ID);
    expect(deps.jobRepository.findById).toHaveBeenCalledTimes(1);
  });

  it('throws ImportJobNotFoundError and never queries records when the job is not found (unknown or not owner)', async () => {
    const deps = createDeps(null, []);
    const useCase = new ListImportRecordsUseCase(deps);

    await expect(
      useCase.execute({ jobId: JOB_ID, userId: 'a-different-user', status: 'UNRESOLVED', take: 50 }),
    ).rejects.toThrow(ImportJobNotFoundError);
    expect(deps.recordRepository.findByJobAndStatus).not.toHaveBeenCalled();
  });

  it('queries findByJobAndStatus with the exact (jobId, status, { afterId, take }) triple', async () => {
    const deps = createDeps(buildJobRecord(), []);
    const useCase = new ListImportRecordsUseCase(deps);

    await useCase.execute({
      jobId: JOB_ID,
      userId: USER_ID,
      status: 'UNRESOLVED',
      afterId: '018f5e3a-6001-7000-9000-0000000000b0',
      take: 10,
    });

    expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledWith(JOB_ID, 'UNRESOLVED', {
      afterId: '018f5e3a-6001-7000-9000-0000000000b0',
      take: 10,
    });
  });

  it('passes the IGNORED status straight through (the other actionable status)', async () => {
    const deps = createDeps(buildJobRecord(), []);
    const useCase = new ListImportRecordsUseCase(deps);

    await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'IGNORED', take: 50 });

    expect(deps.recordRepository.findByJobAndStatus).toHaveBeenCalledWith(
      JOB_ID,
      'IGNORED',
      expect.objectContaining({ take: 50 }),
    );
  });

  it('projects each row into { id, rowNumber, resolutionNote, fileTag } with fileTag taken from rawPayload.fileTag', async () => {
    const row = buildRow({
      id: '018f5e3a-6001-7000-9000-0000000000c1',
      rowNumber: 42,
      resolutionNote: 'ambiguous title',
      rawPayload: { fileTag: TRACKING_V2_TAG, columns: {} },
    });
    const deps = createDeps(buildJobRecord(), [row]);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(result.items).toEqual([
      {
        id: '018f5e3a-6001-7000-9000-0000000000c1',
        rowNumber: 42,
        resolutionNote: 'ambiguous title',
        fileTag: TRACKING_V2_TAG,
        title: null,
        mediaType: null,
      },
    ]);
    // rawPayload / createdAt must NOT leak into the projected item.
    expect(result.items[0]).not.toHaveProperty('rawPayload');
    expect(result.items[0]).not.toHaveProperty('createdAt');
  });

  it('surfaces the show title and a show media-type hint from a series_name column', async () => {
    const row = buildRow({
      rawPayload: { fileTag: TRACKING_V2_TAG, columns: { series_name: 'Fargo' } },
    });
    const deps = createDeps(buildJobRecord(), [row]);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(result.items[0]).toMatchObject({ title: 'Fargo', mediaType: 'show' });
  });

  it('surfaces the movie title and a movie media-type hint from a movie_name column', async () => {
    const row = buildRow({
      rawPayload: { fileTag: 'tracking-prod-records', columns: { movie_name: 'Ant-Man' } },
    });
    const deps = createDeps(buildJobRecord(), [row]);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(result.items[0]).toMatchObject({ title: 'Ant-Man', mediaType: 'movie' });
  });

  it('returns null title/mediaType when no known title column is present', async () => {
    const row = buildRow({ rawPayload: { fileTag: TRACKING_V2_TAG, columns: { foo: 'bar' } } });
    const deps = createDeps(buildJobRecord(), [row]);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(result.items[0]).toMatchObject({ title: null, mediaType: null });
  });

  it('returns items:[] and nextCursor:null when the job has no records in the requested status', async () => {
    const deps = createDeps(buildJobRecord({ unresolvedRecords: 0 }), []);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(result).toEqual({ items: [], nextCursor: null });
  });

  it('emits nextCursor = id of the LAST item when the page is full (items.length === take)', async () => {
    const rows = [
      buildRow({ id: '018f5e3a-6001-7000-9000-0000000000d1', rowNumber: 1 }),
      buildRow({ id: '018f5e3a-6001-7000-9000-0000000000d2', rowNumber: 2 }),
      buildRow({ id: '018f5e3a-6001-7000-9000-0000000000d3', rowNumber: 3 }),
    ];
    const deps = createDeps(buildJobRecord(), rows);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 3 });

    expect(result.items).toHaveLength(3);
    expect(result.nextCursor).toBe('018f5e3a-6001-7000-9000-0000000000d3');
  });

  it('emits nextCursor:null when the page is SHORT (fewer rows than take — last page)', async () => {
    const rows = [
      buildRow({ id: '018f5e3a-6001-7000-9000-0000000000e1', rowNumber: 1 }),
      buildRow({ id: '018f5e3a-6001-7000-9000-0000000000e2', rowNumber: 2 }),
    ];
    const deps = createDeps(buildJobRecord(), rows);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(result.items).toHaveLength(2);
    expect(result.nextCursor).toBeNull();
  });

  it('preserves a null rowNumber and a null resolutionNote on the projected item', async () => {
    const row = buildRow({ rowNumber: null, resolutionNote: null });
    const deps = createDeps(buildJobRecord(), [row]);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(result.items[0]?.rowNumber).toBeNull();
    expect(result.items[0]?.resolutionNote).toBeNull();
  });

  it('falls back to fileTag="" when rawPayload has no string fileTag (malformed payload never 500s)', async () => {
    const rows = [
      buildRow({ id: '018f5e3a-6001-7000-9000-0000000000f1', rawPayload: { columns: {} } }),
      buildRow({ id: '018f5e3a-6001-7000-9000-0000000000f2', rawPayload: 'not-an-object' }),
    ];
    const deps = createDeps(buildJobRecord(), rows);
    const useCase = new ListImportRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID, status: 'UNRESOLVED', take: 50 });

    expect(result.items[0]?.fileTag).toBe('');
    expect(result.items[1]?.fileTag).toBe('');
  });
});

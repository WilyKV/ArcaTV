import { describe, expect, it, jest } from '@jest/globals';

import { ImportJobNotFoundError, ImportJobProcessingError } from '../../domain/errors.js';
import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import type { ImportRecordRepositoryPort } from '../ports/import-record-repository.port.js';
import { RetryUnresolvedRecordsUseCase } from './retry-unresolved-records.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (Feature B — T-h2: RETENTER unresolved)
 * ============================================================================
 * NEW use-case + NEW domain error + TWO new repository methods.
 *
 * 1) NEW domain error (apps/api/src/import/domain/errors.ts) — same
 *    no-argument, anti-enumeration shape as `ImportJobNotFoundError`:
 *
 *      export class ImportJobProcessingError extends Error {
 *        readonly code = 'IMPORT_JOB_PROCESSING';
 *        constructor() {
 *          super('The import job is still being processed.');
 *          this.name = 'ImportJobProcessingError';
 *        }
 *      }
 *
 *    Mapped to HTTP 409 by ImportErrorFilter (see import-error.filter.spec.ts).
 *
 * 2) NEW repository methods:
 *      // ImportRecordRepositoryPort (import-record-repository.port.ts)
 *      resetUnresolvedToPending(jobId: string): Promise<number>;
 *        // updateMany where { importJobId: jobId, status: 'UNRESOLVED' }
 *        //   data { status: 'PENDING', resolutionNote: null }; returns count.
 *      // ImportJobRepositoryPort (import-job-repository.port.ts)
 *      markPending(jobId: string): Promise<void>;
 *        // update { id: jobId } data { status: 'PENDING', completedAt: null }.
 *      // (both scoped ONLY by jobId — the job was already resolved for the
 *      //  current user one layer up, same contract as findByJobAndStatus.)
 *
 * 3) NEW use-case
 *    (apps/api/src/import/application/use-cases/retry-unresolved-records.use-case.ts):
 *
 *      export interface RetryUnresolvedRecordsDeps {
 *        jobRepository: Pick<ImportJobRepositoryPort, 'findById' | 'markPending'>;
 *        recordRepository: Pick<ImportRecordRepositoryPort, 'resetUnresolvedToPending'>;
 *      }
 *      export interface RetryUnresolvedRecordsResult {
 *        job: ImportJobRecord;
 *        requeued: boolean;   // true iff records were reset AND markPending ran
 *      }
 *      export class RetryUnresolvedRecordsUseCase {
 *        constructor(deps: RetryUnresolvedRecordsDeps);
 *        execute(input: { jobId: string; userId: string }): Promise<RetryUnresolvedRecordsResult>;
 *      }
 *
 *    ALGORITHM:
 *      1. `job = await jobRepository.findById(jobId, userId)` — `null` →
 *         `ImportJobNotFoundError` (404, ADR-0009 anti-enumeration).
 *      2. If `job.status` is `'PENDING'` or `'PROCESSING'` → throw
 *         `ImportJobProcessingError` (409) — never disturb a live/queued run.
 *      3. `count = await recordRepository.resetUnresolvedToPending(jobId)`.
 *      4. If `count === 0` → NO-OP idempotent: do NOT call `markPending`, do
 *         NOT signal a re-enqueue. Return `{ job, requeued: false }` (the job
 *         object from step 1, unchanged — no reload).
 *      5. Else `await jobRepository.markPending(jobId)`, then RELOAD via
 *         `findById(jobId, userId)` and return `{ job: <reloaded>, requeued: true }`
 *         (the reloaded job is now PENDING with completedAt null).
 * ============================================================================
 */

const JOB_ID = '018f5e3a-7001-7000-9000-000000000001';
const USER_ID = 'user-1';

function buildJobRecord(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: JOB_ID,
    userId: USER_ID,
    status: 'COMPLETED_WITH_ERRORS',
    sourceFormat: 'v2-consolidated',
    fileName: 'tvtime-export.zip',
    fileChecksum: 'sha256-checksum-abc123',
    totalRecords: 5,
    processedRecords: 2,
    unresolvedRecords: 3,
    startedAt: '2026-07-09T10:00:00.000Z',
    completedAt: '2026-07-09T10:00:05.000Z',
    createdAt: '2026-07-09T09:59:58.000Z',
    ...overrides,
  };
}

function createDeps(resetCount: number, jobs: Array<ImportJobRecord | null>) {
  const findById = jest.fn<ImportJobRepositoryPort['findById']>();
  jobs.forEach((job) => findById.mockResolvedValueOnce(job));
  const jobRepository = {
    findById,
    markPending: jest.fn<ImportJobRepositoryPort['markPending']>(() => Promise.resolve()),
  };
  const recordRepository = {
    resetUnresolvedToPending: jest.fn<ImportRecordRepositoryPort['resetUnresolvedToPending']>(() =>
      Promise.resolve(resetCount),
    ),
  };
  return { jobRepository, recordRepository };
}

describe('RetryUnresolvedRecordsUseCase', () => {
  it('resolves the job for its owner FIRST via findById(jobId, userId)', async () => {
    const deps = createDeps(3, [buildJobRecord(), buildJobRecord({ status: 'PENDING', completedAt: null })]);
    const useCase = new RetryUnresolvedRecordsUseCase(deps);

    await useCase.execute({ jobId: JOB_ID, userId: USER_ID });

    expect(deps.jobRepository.findById).toHaveBeenNthCalledWith(1, JOB_ID, USER_ID);
  });

  it('throws ImportJobNotFoundError and touches nothing when the job is unknown or belongs to another user', async () => {
    const deps = createDeps(0, [null]);
    const useCase = new RetryUnresolvedRecordsUseCase(deps);

    await expect(useCase.execute({ jobId: JOB_ID, userId: 'a-different-user' })).rejects.toThrow(
      ImportJobNotFoundError,
    );
    expect(deps.recordRepository.resetUnresolvedToPending).not.toHaveBeenCalled();
    expect(deps.jobRepository.markPending).not.toHaveBeenCalled();
  });

  it('resets UNRESOLVED->PENDING, calls markPending, and returns the reloaded PENDING job with requeued:true (COMPLETED_WITH_ERRORS, 3 unresolved)', async () => {
    const reloaded = buildJobRecord({ status: 'PENDING', completedAt: null });
    const deps = createDeps(3, [buildJobRecord(), reloaded]);
    const useCase = new RetryUnresolvedRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID });

    expect(deps.recordRepository.resetUnresolvedToPending).toHaveBeenCalledWith(JOB_ID);
    expect(deps.jobRepository.markPending).toHaveBeenCalledWith(JOB_ID);
    expect(deps.jobRepository.markPending).toHaveBeenCalledTimes(1);
    expect(result.requeued).toBe(true);
    expect(result.job).toEqual(reloaded);
    expect(result.job.status).toBe('PENDING');
    expect(result.job.completedAt).toBeNull();
  });

  it('reloads the job AFTER markPending (findById called a second time)', async () => {
    const reloaded = buildJobRecord({ status: 'PENDING', completedAt: null });
    const deps = createDeps(3, [buildJobRecord(), reloaded]);
    const useCase = new RetryUnresolvedRecordsUseCase(deps);

    await useCase.execute({ jobId: JOB_ID, userId: USER_ID });

    expect(deps.jobRepository.findById).toHaveBeenCalledTimes(2);
    expect(deps.jobRepository.findById).toHaveBeenNthCalledWith(2, JOB_ID, USER_ID);
    const resetOrder = deps.recordRepository.resetUnresolvedToPending.mock.invocationCallOrder[0] ?? 0;
    const markPendingOrder = deps.jobRepository.markPending.mock.invocationCallOrder[0] ?? 0;
    expect(resetOrder).toBeLessThan(markPendingOrder);
  });

  it('is a NO-OP when there are 0 unresolved records: does NOT markPending, requeued:false, returns the unchanged job', async () => {
    const original = buildJobRecord({ status: 'COMPLETED', processedRecords: 5, unresolvedRecords: 0 });
    const deps = createDeps(0, [original]);
    const useCase = new RetryUnresolvedRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID });

    expect(deps.recordRepository.resetUnresolvedToPending).toHaveBeenCalledWith(JOB_ID);
    expect(deps.jobRepository.markPending).not.toHaveBeenCalled();
    // No reload on the no-op path — findById ran exactly once (the guard read).
    expect(deps.jobRepository.findById).toHaveBeenCalledTimes(1);
    expect(result.requeued).toBe(false);
    expect(result.job).toEqual(original);
  });

  it('throws ImportJobProcessingError and resets nothing when the job is still PROCESSING', async () => {
    const deps = createDeps(0, [buildJobRecord({ status: 'PROCESSING', completedAt: null })]);
    const useCase = new RetryUnresolvedRecordsUseCase(deps);

    await expect(useCase.execute({ jobId: JOB_ID, userId: USER_ID })).rejects.toThrow(ImportJobProcessingError);
    expect(deps.recordRepository.resetUnresolvedToPending).not.toHaveBeenCalled();
    expect(deps.jobRepository.markPending).not.toHaveBeenCalled();
  });

  it('throws ImportJobProcessingError when the job is still PENDING (queued run not yet started)', async () => {
    const deps = createDeps(0, [buildJobRecord({ status: 'PENDING', completedAt: null })]);
    const useCase = new RetryUnresolvedRecordsUseCase(deps);

    await expect(useCase.execute({ jobId: JOB_ID, userId: USER_ID })).rejects.toThrow(ImportJobProcessingError);
    expect(deps.recordRepository.resetUnresolvedToPending).not.toHaveBeenCalled();
  });

  it('allows retrying a FAILED job (only PENDING/PROCESSING are guarded)', async () => {
    const reloaded = buildJobRecord({ status: 'PENDING', completedAt: null });
    const deps = createDeps(2, [buildJobRecord({ status: 'FAILED' }), reloaded]);
    const useCase = new RetryUnresolvedRecordsUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, userId: USER_ID });

    expect(deps.recordRepository.resetUnresolvedToPending).toHaveBeenCalledWith(JOB_ID);
    expect(result.requeued).toBe(true);
  });
});

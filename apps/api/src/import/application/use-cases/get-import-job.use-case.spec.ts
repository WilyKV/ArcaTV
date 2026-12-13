import { describe, expect, it, jest } from '@jest/globals';

import { ImportJobNotFoundError } from '../../domain/errors.js';
import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import { GetImportJobUseCase } from './get-import-job.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-b2 — read-side use-cases)
 * ============================================================================
 * Expected contract for the (not-yet-written) production code:
 *
 *   // apps/api/src/import/domain/errors.ts
 *   export class ImportJobNotFoundError extends Error {
 *     readonly code = 'IMPORT_JOB_NOT_FOUND'; // module-local literal is fine,
 *                                             // mirrors TrackedItemInvariantViolationError's
 *                                             // precedent in tracking/domain/errors.ts —
 *                                             // no caller-supplied input, anti-enumeration.
 *     constructor(); // takes NOTHING — same 404 whether the job truly
 *                    // doesn't exist or belongs to a different user.
 *   }
 *
 *   // apps/api/src/import/application/use-cases/get-import-job.use-case.ts
 *   export class GetImportJobUseCase {
 *     constructor(deps: { jobRepository: ImportJobRepositoryPort });
 *     execute(jobId: string, userId: string): Promise<ImportJobRecord>;
 *   }
 *
 * Behavior:
 *   - Delegates straight to `jobRepository.findById(jobId, userId)` (same
 *     argument order as the port already fixes:
 *     apps/api/src/import/application/ports/import-job-repository.port.ts).
 *   - If the repository returns `null` — whether the job truly doesn't exist
 *     OR exists but belongs to a different user — throws
 *     `ImportJobNotFoundError`, byte-for-byte the same in both cases (OWASP
 *     A01 isolation, mirrors every other module's *NotFoundError contract).
 *   - Otherwise returns the `ImportJobRecord` as-is (no re-shaping — mapping
 *     to the wire `ImportJobResponse` is the controller's job).
 * ============================================================================
 */

// UUID-shaped so this fixture stays valid once `importJobResponseSchema.id`
// is tightened to `z.string().uuid()` (packages/shared/src/contracts/
// import.contract.ts) — kept consistent with the id shape used everywhere
// else even though this use-case-level spec never itself calls that schema
// (mapping to the wire shape is the controller's job, see
// import.controller.spec.ts).
const JOB_ID = '018f5e3a-1001-7000-9000-000000000001';
const USER_ID = 'user-1';

function buildJobRecord(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: JOB_ID,
    userId: USER_ID,
    status: 'PENDING',
    sourceFormat: 'v2-consolidated',
    fileName: 'tvtime-export.zip',
    fileChecksum: 'sha256-checksum-abc123',
    totalRecords: 3,
    processedRecords: 0,
    unresolvedRecords: 0,
    startedAt: null,
    completedAt: null,
    createdAt: '2026-07-09T10:00:00.000Z',
    ...overrides,
  };
}

function createDeps(job: ImportJobRecord | null) {
  const jobRepository = {
    findByChecksum: jest.fn<ImportJobRepositoryPort['findByChecksum']>((_userId: string, _checksum: string) =>
      Promise.resolve(null),
    ),
    create: jest.fn<ImportJobRepositoryPort['create']>(() => {
      throw new Error('GetImportJobUseCase must never call jobRepository.create');
    }),
    findById: jest.fn<ImportJobRepositoryPort['findById']>((_jobId: string, _userId: string) =>
      Promise.resolve(job),
    ),
    findAllByUser: jest.fn<ImportJobRepositoryPort['findAllByUser']>((_userId: string) => {
      throw new Error('GetImportJobUseCase must never call jobRepository.findAllByUser');
    }),
  };
  return { jobRepository };
}

describe('GetImportJobUseCase', () => {
  it("calls jobRepository.findById with the exact (jobId, userId) pair, in that order", async () => {
    const deps = createDeps(buildJobRecord());
    const useCase = new GetImportJobUseCase(deps);

    await useCase.execute(JOB_ID, USER_ID);

    expect(deps.jobRepository.findById).toHaveBeenCalledWith(JOB_ID, USER_ID);
    expect(deps.jobRepository.findById).toHaveBeenCalledTimes(1);
  });

  it('returns the ImportJobRecord as-is when the repository finds it', async () => {
    const job = buildJobRecord({ status: 'COMPLETED', totalRecords: 42 });
    const deps = createDeps(job);
    const useCase = new GetImportJobUseCase(deps);

    const result = await useCase.execute(JOB_ID, USER_ID);

    expect(result).toEqual(job);
  });

  it('throws ImportJobNotFoundError when no job exists for this id at all', async () => {
    const deps = createDeps(null);
    const useCase = new GetImportJobUseCase(deps);

    await expect(useCase.execute('unknown-job-id', USER_ID)).rejects.toThrow(ImportJobNotFoundError);
  });

  it('throws the SAME ImportJobNotFoundError (byte-for-byte) when the job exists but belongs to a different user (anti-enumeration)', async () => {
    // The repository itself is responsible for scoping by userId (see
    // import-repositories.integration-spec.ts) — from this use-case's point
    // of view, "belongs to another user" and "doesn't exist" are
    // indistinguishable: both surface as jobRepository.findById returning
    // null, and both must produce the identical error.
    const notFoundForThisUser = createDeps(null);
    const notFoundAtAll = createDeps(null);

    const errorForOtherUsersJob = await new GetImportJobUseCase(notFoundForThisUser)
      .execute(JOB_ID, 'some-other-user')
      .catch((error: unknown) => error);
    const errorForMissingJob = await new GetImportJobUseCase(notFoundAtAll)
      .execute('truly-unknown-id', USER_ID)
      .catch((error: unknown) => error);

    expect(errorForOtherUsersJob).toBeInstanceOf(ImportJobNotFoundError);
    expect(errorForMissingJob).toBeInstanceOf(ImportJobNotFoundError);
    expect((errorForOtherUsersJob as ImportJobNotFoundError).message).toBe(
      (errorForMissingJob as ImportJobNotFoundError).message,
    );
    expect((errorForOtherUsersJob as ImportJobNotFoundError).code).toBe(
      (errorForMissingJob as ImportJobNotFoundError).code,
    );
  });

  it('never calls jobRepository.create or findAllByUser', async () => {
    const deps = createDeps(buildJobRecord());
    const useCase = new GetImportJobUseCase(deps);

    await useCase.execute(JOB_ID, USER_ID);

    expect(deps.jobRepository.create).not.toHaveBeenCalled();
    expect(deps.jobRepository.findAllByUser).not.toHaveBeenCalled();
  });
});

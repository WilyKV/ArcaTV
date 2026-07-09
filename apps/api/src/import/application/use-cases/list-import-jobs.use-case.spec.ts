import { describe, expect, it, jest } from '@jest/globals';

import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import { ListImportJobsUseCase } from './list-import-jobs.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-b2 — read-side use-cases)
 * ============================================================================
 * Expected contract for the (not-yet-written) production code:
 *
 *   // apps/api/src/import/application/use-cases/list-import-jobs.use-case.ts
 *   export class ListImportJobsUseCase {
 *     constructor(deps: { jobRepository: ImportJobRepositoryPort });
 *     execute(userId: string): Promise<ImportJobRecord[]>;
 *   }
 *
 * Behavior: a thin pass-through to `jobRepository.findAllByUser(userId)` —
 * no filtering/sorting/pagination logic of its own (that would be a later
 * tranche's concern if ever needed). Isolation is entirely the repository's
 * responsibility (see import-repositories.integration-spec.ts): this
 * use-case never touches any other repository method and never mixes in
 * jobs for any user other than the one it was called with.
 * ============================================================================
 */

const USER_ID = 'user-1';

// UUID-shaped fixture ids (see get-import-job.use-case.spec.ts's own note):
// keeps every import-module fixture id consistent with
// `importJobResponseSchema.id` being tightened to `z.string().uuid()`.
const JOB_ID_DEFAULT = '018f5e3a-2001-7000-9000-000000000001';
const JOB_ID_A = '018f5e3a-2002-7000-9000-00000000000a';
const JOB_ID_B = '018f5e3a-2003-7000-9000-00000000000b';

function buildJobRecord(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: JOB_ID_DEFAULT,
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

function createDeps(jobs: ImportJobRecord[]) {
  const jobRepository = {
    findByChecksum: jest.fn<ImportJobRepositoryPort['findByChecksum']>(() => {
      throw new Error('ListImportJobsUseCase must never call jobRepository.findByChecksum');
    }),
    create: jest.fn<ImportJobRepositoryPort['create']>(() => {
      throw new Error('ListImportJobsUseCase must never call jobRepository.create');
    }),
    findById: jest.fn<ImportJobRepositoryPort['findById']>(() => {
      throw new Error('ListImportJobsUseCase must never call jobRepository.findById');
    }),
    findAllByUser: jest.fn<ImportJobRepositoryPort['findAllByUser']>((_userId: string) => Promise.resolve(jobs)),
  };
  return { jobRepository };
}

describe('ListImportJobsUseCase', () => {
  it('calls jobRepository.findAllByUser with the exact userId supplied', async () => {
    const deps = createDeps([buildJobRecord()]);
    const useCase = new ListImportJobsUseCase(deps);

    await useCase.execute(USER_ID);

    expect(deps.jobRepository.findAllByUser).toHaveBeenCalledWith(USER_ID);
    expect(deps.jobRepository.findAllByUser).toHaveBeenCalledTimes(1);
  });

  it("returns exactly what the repository returns for this user's jobs", async () => {
    const jobs = [
      buildJobRecord({ id: JOB_ID_A, status: 'COMPLETED' }),
      buildJobRecord({ id: JOB_ID_B, status: 'PENDING' }),
    ];
    const deps = createDeps(jobs);
    const useCase = new ListImportJobsUseCase(deps);

    const result = await useCase.execute(USER_ID);

    expect(result).toEqual(jobs);
  });

  it('returns an empty array when the user has no import jobs at all (not an error)', async () => {
    const deps = createDeps([]);
    const useCase = new ListImportJobsUseCase(deps);

    const result = await useCase.execute(USER_ID);

    expect(result).toEqual([]);
  });

  it('never calls findByChecksum/create/findById — only findAllByUser', async () => {
    const deps = createDeps([buildJobRecord()]);
    const useCase = new ListImportJobsUseCase(deps);

    await useCase.execute(USER_ID);

    expect(deps.jobRepository.findByChecksum).not.toHaveBeenCalled();
    expect(deps.jobRepository.create).not.toHaveBeenCalled();
    expect(deps.jobRepository.findById).not.toHaveBeenCalled();
  });

  it('passes a DIFFERENT userId through verbatim — never substitutes/normalizes it', async () => {
    const deps = createDeps([]);
    const useCase = new ListImportJobsUseCase(deps);

    await useCase.execute('a-completely-different-user');

    expect(deps.jobRepository.findAllByUser).toHaveBeenCalledWith('a-completely-different-user');
  });
});

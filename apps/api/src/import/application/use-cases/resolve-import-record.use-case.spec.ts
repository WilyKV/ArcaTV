import { describe, expect, it, jest } from '@jest/globals';

import { ImportJobNotFoundError } from '../../domain/errors.js';
import type { ImportJobRecord } from '../ports/import-job-repository.port.js';
import { ResolveImportRecordUseCase } from './resolve-import-record.use-case.js';

const JOB_ID = '11111111-1111-4111-8111-111111111111';
const RECORD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

function job(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: JOB_ID,
    userId: USER_ID,
    status: 'COMPLETED_WITH_ERRORS',
    sourceFormat: null,
    fileName: 'export.zip',
    checksum: 'abc',
    totalRecords: 10,
    processedRecords: 8,
    unresolvedRecords: 2,
    startedAt: null,
    completedAt: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  } as ImportJobRecord;
}

function createDeps() {
  const findById = jest.fn<(jobId: string, userId: string) => Promise<ImportJobRecord | null>>(() =>
    Promise.resolve(job()),
  );
  const refreshCounters =
    jest.fn<(jobId: string) => Promise<{ processedRecords: number; unresolvedRecords: number }>>(() =>
      Promise.resolve({ processedRecords: 9, unresolvedRecords: 1 }),
    );
  const resolveUnresolvedRecord =
    jest.fn<(jobId: string, recordId: string, note: string | null) => Promise<number>>(() => Promise.resolve(1));
  return {
    deps: { jobRepository: { findById, refreshCounters }, recordRepository: { resolveUnresolvedRecord } },
    findById,
    refreshCounters,
    resolveUnresolvedRecord,
  };
}

describe('ResolveImportRecordUseCase', () => {
  it('resolves the record (job-scoped), refreshes counters, and returns the reloaded job', async () => {
    const { deps, findById, refreshCounters, resolveUnresolvedRecord } = createDeps();
    findById
      .mockResolvedValueOnce(job())
      .mockResolvedValueOnce(job({ status: 'COMPLETED_WITH_ERRORS', processedRecords: 9, unresolvedRecords: 1 }));
    const useCase = new ResolveImportRecordUseCase(deps);

    const result = await useCase.execute({ jobId: JOB_ID, recordId: RECORD_ID, userId: USER_ID });

    expect(resolveUnresolvedRecord).toHaveBeenCalledWith(JOB_ID, RECORD_ID, expect.any(String));
    expect(refreshCounters).toHaveBeenCalledWith(JOB_ID);
    expect(result.unresolvedRecords).toBe(1);
  });

  it('throws 404 when the job is not the user’s (never touches the record)', async () => {
    const { deps, findById, resolveUnresolvedRecord } = createDeps();
    findById.mockResolvedValue(null);
    const useCase = new ResolveImportRecordUseCase(deps);

    await expect(useCase.execute({ jobId: JOB_ID, recordId: RECORD_ID, userId: USER_ID })).rejects.toBeInstanceOf(
      ImportJobNotFoundError,
    );
    expect(resolveUnresolvedRecord).not.toHaveBeenCalled();
  });

  it('throws 404 when the record is unknown/foreign/already resolved (0 rows changed)', async () => {
    const { deps, resolveUnresolvedRecord, refreshCounters } = createDeps();
    resolveUnresolvedRecord.mockResolvedValue(0);
    const useCase = new ResolveImportRecordUseCase(deps);

    await expect(useCase.execute({ jobId: JOB_ID, recordId: RECORD_ID, userId: USER_ID })).rejects.toBeInstanceOf(
      ImportJobNotFoundError,
    );
    expect(refreshCounters).not.toHaveBeenCalled();
  });
});

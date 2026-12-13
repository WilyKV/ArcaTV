/**
 * RED phase — M1 import, tranche T-g.3 (Module M1, front — couche hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/import/hooks/use-import.ts
 *     (useImportJobs, useImportJob, useUploadImport)
 *
 * Mocking strategy: mock the `import.api` module (`uploadImport`,
 * `getImportJob`, `listImportJobs`) directly via `vi.mock` + `vi.hoisted`,
 * one level below the hooks under test — mirrors
 * tests/features/favorites/use-favorites.spec.tsx. The real
 * `import.constants.ts` is NOT mocked, so `useImportJob`'s refetchInterval
 * uses the genuine IMPORT_POLL_INTERVAL_MS (1500) and isImportTerminal().
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — symbols these tests require
 * (src/features/import/hooks/use-import.ts):
 *
 *   useImportJobs(): UseQueryResult<ImportJobListResponse>
 *     - queryKey: ['import', 'jobs']
 *     - queryFn:  listImportJobs
 *
 *   useImportJob(importJobId: string | undefined): UseQueryResult<ImportJobResponse>
 *     - queryKey: ['import', 'job', importJobId]
 *     - queryFn:  () => getImportJob(importJobId!)   // id is defined when enabled
 *     - enabled:  importJobId !== undefined
 *     - refetchInterval: a FUNCTION of the query, so polling self-stops. In
 *       TanStack Query v5 the callback receives the `Query` object; return
 *       IMPORT_POLL_INTERVAL_MS while the job is still active, otherwise
 *       `false`. Concretely:
 *
 *         refetchInterval: (query) => {
 *           if (query.state.status === 'error') return false;   // no poll on error
 *           const status = query.state.data?.status;
 *           return status !== undefined && !isImportTerminal(status)
 *             ? IMPORT_POLL_INTERVAL_MS
 *             : false;                                          // no data yet OR terminal
 *         }
 *
 *   useUploadImport(): UseMutationResult<ImportJobResponse, Error, File>
 *     - mutationFn: (file: File) => uploadImport(file)
 *     - onSuccess(job):
 *         queryClient.setQueryData(['import', 'job', job.id], job); // prime cache
 *         void queryClient.invalidateQueries({ queryKey: ['import', 'jobs'] });
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE — fake-timers pattern for the polling (refetchInterval) tests.
 *
 * This repo's vitest.config.ts sets `fakeTimers.shouldAdvanceTime: true` and
 * fakes setTimeout/clearTimeout/setInterval/clearInterval/Date (but NOT
 * queueMicrotask/nextTick — RTL's act() relies on real microtasks). Because
 * of `shouldAdvanceTime`, RTL's `waitFor` still makes progress under fake
 * timers, so we can freely mix `waitFor` with manual clock advances.
 *
 * The pattern that works here:
 *   - Scope fake timers to the polling `describe` only:
 *       beforeEach(() => vi.useFakeTimers());
 *       afterEach(()  => vi.useRealTimers());
 *   - After the initial fetch has resolved (assert via `waitFor`), drive the
 *     refetchInterval with the ASYNC advancer so TanStack Query can flush its
 *     internal promise chain between ticks:
 *       await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
 *     `advanceTimersByTimeAsync` (not the sync variant) is essential — the
 *     refetch's queryFn is async and only re-runs once microtasks flush.
 * ────────────────────────────────────────────────────────────────────────
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ImportJobListResponse, ImportJobResponse, ImportRecordListResponse } from '@arcatv/shared';

const importApiMocks = vi.hoisted(() => ({
  uploadImport: vi.fn<(file: File) => Promise<ImportJobResponse>>(),
  getImportJob: vi.fn<(id: string) => Promise<ImportJobResponse>>(),
  listImportJobs: vi.fn<() => Promise<ImportJobListResponse>>(),
  listImportRecords:
    vi.fn<(jobId: string, params?: { status?: string; afterId?: string }) => Promise<ImportRecordListResponse>>(),
  retryImport: vi.fn<(jobId: string) => Promise<ImportJobResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/import.api.js', () => importApiMocks);

// Imported after the mock above so the hooks resolve the mocked import.api.
import {
  useImportJob,
  useImportJobs,
  useImportRecords,
  useRetryImport,
  useUploadImport,
} from '../../../src/features/import/hooks/use-import.js';

const PENDING_JOB_ID = '33333333-3333-4333-8333-333333333333';

const pendingJob: ImportJobResponse = {
  id: PENDING_JOB_ID,
  status: 'PENDING',
  sourceFormat: null,
  fileName: 'tvtime-export.zip',
  totalRecords: null,
  processedRecords: 0,
  unresolvedRecords: 0,
  startedAt: null,
  completedAt: null,
  createdAt: new Date().toISOString(),
};

const processingJob: ImportJobResponse = { ...pendingJob, status: 'PROCESSING', totalRecords: 120, processedRecords: 40 };

const completedJob: ImportJobResponse = {
  ...pendingJob,
  status: 'COMPLETED',
  sourceFormat: 'tvtime-gdpr',
  totalRecords: 120,
  processedRecords: 120,
  startedAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
};

const withErrorsJob: ImportJobResponse = {
  ...completedJob,
  status: 'COMPLETED_WITH_ERRORS',
  processedRecords: 118,
  unresolvedRecords: 2,
};

const recordsPage: ImportRecordListResponse = {
  items: [
    { id: '66666666-6666-4666-8666-666666666666', rowNumber: 12, resolutionNote: 'No match', fileTag: 'seen_episode', title: 'A Show', mediaType: 'show' },
    { id: '77777777-7777-4777-8777-777777777777', rowNumber: null, resolutionNote: null, fileTag: 'tracking', title: null, mediaType: null },
  ],
  nextCursor: '77777777-7777-4777-8777-777777777777',
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

describe('use-import', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('useImportJobs', () => {
    it('should call listImportJobs and expose the resolved jobs', async () => {
      importApiMocks.listImportJobs.mockResolvedValue([completedJob, pendingJob]);

      const { result } = renderHook(() => useImportJobs(), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.data).toEqual([completedJob, pendingJob]));
    });

    it('should use the ["import","jobs"] query key', async () => {
      importApiMocks.listImportJobs.mockResolvedValue([]);
      const queryClient = newQueryClient();

      renderHook(() => useImportJobs(), { wrapper: createWrapper(queryClient) });

      await waitFor(() => {
        expect(queryClient.getQueryCache().find({ queryKey: ['import', 'jobs'] })).toBeDefined();
      });
    });

    it('should expose isError when the query rejects', async () => {
      importApiMocks.listImportJobs.mockRejectedValue(new Error('network error'));

      const { result } = renderHook(() => useImportJobs(), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.isError).toBe(true));
    });
  });

  describe('useImportJob', () => {
    it('should call getImportJob with the given id and expose the resolved job', async () => {
      importApiMocks.getImportJob.mockResolvedValue(completedJob);

      const { result } = renderHook(() => useImportJob(PENDING_JOB_ID), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.data).toEqual(completedJob));
      expect(importApiMocks.getImportJob).toHaveBeenCalledWith(PENDING_JOB_ID);
    });

    it('should use the ["import","job", id] query key', async () => {
      importApiMocks.getImportJob.mockResolvedValue(completedJob);
      const queryClient = newQueryClient();

      renderHook(() => useImportJob(PENDING_JOB_ID), { wrapper: createWrapper(queryClient) });

      await waitFor(() => {
        expect(queryClient.getQueryCache().find({ queryKey: ['import', 'job', PENDING_JOB_ID] })).toBeDefined();
      });
    });

    it('should NOT fetch when the id is undefined (enabled:false)', async () => {
      importApiMocks.getImportJob.mockResolvedValue(completedJob);

      const { result } = renderHook(() => useImportJob(undefined), { wrapper: createWrapper(newQueryClient()) });

      // Give any (erroneous) query a chance to fire, then assert it never did.
      await waitFor(() => expect(result.current.fetchStatus).toBe('idle'));
      expect(importApiMocks.getImportJob).not.toHaveBeenCalled();
    });

    describe('polling (refetchInterval) — fake timers', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('should keep polling getImportJob while the job is active (PENDING/PROCESSING)', async () => {
        importApiMocks.getImportJob.mockResolvedValue(processingJob);

        renderHook(() => useImportJob(PENDING_JOB_ID), { wrapper: createWrapper(newQueryClient()) });

        // Initial fetch.
        await waitFor(() => expect(importApiMocks.getImportJob).toHaveBeenCalledTimes(1));

        // One poll cadence later → a second fetch (job still active).
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1500);
        });
        await waitFor(() => expect(importApiMocks.getImportJob).toHaveBeenCalledTimes(2));

        // And it keeps going on the next tick.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1500);
        });
        await waitFor(() => expect(importApiMocks.getImportJob).toHaveBeenCalledTimes(3));
      });

      it('should stop polling once the job reaches a terminal status (COMPLETED)', async () => {
        importApiMocks.getImportJob.mockResolvedValue(completedJob);

        renderHook(() => useImportJob(PENDING_JOB_ID), { wrapper: createWrapper(newQueryClient()) });

        // Initial fetch resolves to a terminal job.
        await waitFor(() => expect(importApiMocks.getImportJob).toHaveBeenCalledTimes(1));

        // Advancing well past several cadences must NOT trigger any refetch.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1500 * 5);
        });

        expect(importApiMocks.getImportJob).toHaveBeenCalledTimes(1);
      });

      it('should not poll when the query is in an error state', async () => {
        importApiMocks.getImportJob.mockRejectedValue(new Error('boom'));

        const { result } = renderHook(() => useImportJob(PENDING_JOB_ID), { wrapper: createWrapper(newQueryClient()) });

        await waitFor(() => expect(result.current.isError).toBe(true));
        const callsAfterError = importApiMocks.getImportJob.mock.calls.length;

        await act(async () => {
          await vi.advanceTimersByTimeAsync(1500 * 5);
        });

        expect(importApiMocks.getImportJob).toHaveBeenCalledTimes(callsAfterError);
      });
    });
  });

  describe('useUploadImport', () => {
    const zipFile = (): File => new File(['PK fake zip'], 'tvtime-export.zip', { type: 'application/zip' });

    it('should call uploadImport with the given file when mutate is invoked', async () => {
      importApiMocks.uploadImport.mockResolvedValue(pendingJob);
      const file = zipFile();
      const { result } = renderHook(() => useUploadImport(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(file);

      await waitFor(() => expect(importApiMocks.uploadImport).toHaveBeenCalledWith(file));
    });

    it('should prime the ["import","job", id] cache with the returned job on success', async () => {
      importApiMocks.uploadImport.mockResolvedValue(pendingJob);
      const queryClient = newQueryClient();
      const setSpy = vi.spyOn(queryClient, 'setQueryData');

      const { result } = renderHook(() => useUploadImport(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(zipFile());

      await waitFor(() =>
        expect(setSpy).toHaveBeenCalledWith(['import', 'job', pendingJob.id], pendingJob),
      );
      // The cache entry is actually readable afterwards.
      expect(queryClient.getQueryData(['import', 'job', pendingJob.id])).toEqual(pendingJob);
    });

    it('should invalidate the ["import","jobs"] list on success', async () => {
      importApiMocks.uploadImport.mockResolvedValue(pendingJob);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useUploadImport(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(zipFile());

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['import', 'jobs'] }));
    });

    it('should neither prime the cache nor invalidate anything when the upload fails', async () => {
      importApiMocks.uploadImport.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const setSpy = vi.spyOn(queryClient, 'setQueryData');
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useUploadImport(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(zipFile());

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(setSpy).not.toHaveBeenCalled();
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('should expose isSuccess and the resolved job once the upload succeeds', async () => {
      importApiMocks.uploadImport.mockResolvedValue(pendingJob);
      const { result } = renderHook(() => useUploadImport(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(zipFile());

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toEqual(pendingJob);
    });

    it('should expose isError when the upload rejects', async () => {
      importApiMocks.uploadImport.mockRejectedValue(new Error('boom'));
      const { result } = renderHook(() => useUploadImport(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(zipFile());

      await waitFor(() => expect(result.current.isError).toBe(true));
    });
  });

  /**
   * ────────────────────────────────────────────────────────────────────────
   * Feature B — front (hooks layer).
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER — symbols these tests require
   * (src/features/import/hooks/use-import.ts):
   *
   *   useImportRecords(
   *     jobId: string | undefined,
   *     params?: { status?: ImportRecordStatus; afterId?: string },
   *   ): UseQueryResult<ImportRecordListResponse>
   *     - queryKey: ['import', 'records', jobId, params?.status ?? 'UNRESOLVED']
   *       (the status segment keeps UNRESOLVED and IGNORED views in distinct
   *        cache entries; the default 'UNRESOLVED' MUST be baked into the key so
   *        the key is stable whether or not the caller passes a status).
   *     - queryFn: () => listImportRecords(jobId!, params)  // id defined when enabled
   *     - enabled: jobId !== undefined
   *     - v1 is a SIMPLE single-page query (page 1). `nextCursor` is exposed by
   *       the contract for a future "load more"/useInfiniteQuery, but is NOT
   *       wired here — do not add pagination in this tranche.
   *
   *   useRetryImport(): UseMutationResult<ImportJobResponse, Error, string>
   *     - mutationFn: (jobId: string) => retryImport(jobId)
   *     - onSuccess(job):
   *         queryClient.setQueryData(['import', 'job', job.id], job);   // prime cache → re-queued job is PENDING again,
   *                                                                     //   so useImportJob's refetchInterval resumes polling
   *         void queryClient.invalidateQueries({ queryKey: ['import', 'jobs'] });
   *         void queryClient.invalidateQueries({ queryKey: ['import', 'records', job.id] });
   * ────────────────────────────────────────────────────────────────────────
   */
  describe('useImportRecords', () => {
    const JOB_ID = '44444444-4444-4444-8444-444444444444';

    it('should call listImportRecords with the given id and expose the resolved page', async () => {
      importApiMocks.listImportRecords.mockResolvedValue(recordsPage);

      const { result } = renderHook(() => useImportRecords(JOB_ID), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.data).toEqual(recordsPage));
      // Only the jobId positional arg is asserted here (params arity is covered by the next test).
      expect(importApiMocks.listImportRecords.mock.calls[0]?.[0]).toBe(JOB_ID);
    });

    it('should forward the params (status/afterId) through to listImportRecords', async () => {
      importApiMocks.listImportRecords.mockResolvedValue(recordsPage);
      const params = { status: 'UNRESOLVED' as const, afterId: '55555555-5555-4555-8555-555555555555' };

      renderHook(() => useImportRecords(JOB_ID, params), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(importApiMocks.listImportRecords).toHaveBeenCalledWith(JOB_ID, params));
    });

    it('should use the ["import","records", jobId, "UNRESOLVED"] query key by default', async () => {
      importApiMocks.listImportRecords.mockResolvedValue(recordsPage);
      const queryClient = newQueryClient();

      renderHook(() => useImportRecords(JOB_ID), { wrapper: createWrapper(queryClient) });

      await waitFor(() => {
        expect(queryClient.getQueryCache().find({ queryKey: ['import', 'records', JOB_ID, 'UNRESOLVED'] })).toBeDefined();
      });
    });

    it('should key IGNORED records separately from UNRESOLVED records', async () => {
      importApiMocks.listImportRecords.mockResolvedValue(recordsPage);
      const queryClient = newQueryClient();

      renderHook(() => useImportRecords(JOB_ID, { status: 'IGNORED' }), { wrapper: createWrapper(queryClient) });

      await waitFor(() => {
        expect(queryClient.getQueryCache().find({ queryKey: ['import', 'records', JOB_ID, 'IGNORED'] })).toBeDefined();
      });
    });

    it('should NOT fetch when the jobId is undefined (enabled:false)', async () => {
      importApiMocks.listImportRecords.mockResolvedValue(recordsPage);

      const { result } = renderHook(() => useImportRecords(undefined), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.fetchStatus).toBe('idle'));
      expect(importApiMocks.listImportRecords).not.toHaveBeenCalled();
    });

    it('should expose isError when the records query rejects', async () => {
      importApiMocks.listImportRecords.mockRejectedValue(new Error('network error'));

      const { result } = renderHook(() => useImportRecords(JOB_ID), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.isError).toBe(true));
    });
  });

  describe('useRetryImport', () => {
    const JOB_ID = withErrorsJob.id;

    it('should call retryImport with the given jobId when mutate is invoked', async () => {
      importApiMocks.retryImport.mockResolvedValue({ ...withErrorsJob, status: 'PENDING' });

      const { result } = renderHook(() => useRetryImport(), { wrapper: createWrapper(newQueryClient()) });
      result.current.mutate(JOB_ID);

      await waitFor(() => expect(importApiMocks.retryImport).toHaveBeenCalledWith(JOB_ID));
    });

    it('should prime the ["import","job", id] cache with the re-queued (PENDING) job on success', async () => {
      const requeued: ImportJobResponse = { ...withErrorsJob, status: 'PENDING' };
      importApiMocks.retryImport.mockResolvedValue(requeued);
      const queryClient = newQueryClient();
      const setSpy = vi.spyOn(queryClient, 'setQueryData');

      const { result } = renderHook(() => useRetryImport(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(JOB_ID);

      await waitFor(() => expect(setSpy).toHaveBeenCalledWith(['import', 'job', requeued.id], requeued));
      expect(queryClient.getQueryData(['import', 'job', requeued.id])).toEqual(requeued);
    });

    it('should invalidate the ["import","jobs"] list on success', async () => {
      importApiMocks.retryImport.mockResolvedValue({ ...withErrorsJob, status: 'PENDING' });
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRetryImport(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(JOB_ID);

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['import', 'jobs'] }));
    });

    it('should invalidate the ["import","records", id] list for the retried job on success', async () => {
      importApiMocks.retryImport.mockResolvedValue({ ...withErrorsJob, status: 'PENDING' });
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRetryImport(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(JOB_ID);

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['import', 'records', JOB_ID] }));
    });

    it('should neither prime the cache nor invalidate anything when the retry fails', async () => {
      importApiMocks.retryImport.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const setSpy = vi.spyOn(queryClient, 'setQueryData');
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRetryImport(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(JOB_ID);

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(setSpy).not.toHaveBeenCalled();
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('should expose isPending while the retry is in flight', async () => {
      let resolveRetry: ((job: ImportJobResponse) => void) | undefined;
      importApiMocks.retryImport.mockReturnValue(
        new Promise<ImportJobResponse>((resolve) => {
          resolveRetry = resolve;
        }),
      );

      const { result } = renderHook(() => useRetryImport(), { wrapper: createWrapper(newQueryClient()) });
      result.current.mutate(JOB_ID);

      await waitFor(() => expect(result.current.isPending).toBe(true));

      resolveRetry?.({ ...withErrorsJob, status: 'PENDING' });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });
  });
});

/**
 * RED phase — T5a (Module C, front, progression + marquage — couche
 * endpoints + hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/tracking/hooks/use-progress.ts (useProgress)
 *
 * Mocking strategy: mock the `tracking.api` module (`getProgress`) directly
 * via `vi.mock` + `vi.hoisted`, one level below the hook under test —
 * mirrors tests/features/media/use-show.spec.tsx / use-library.spec.tsx.
 * This keeps the hook spec focused on TanStack Query wiring (queryKey
 * shape, the `enabled` option, queryFn invocation, exposed states)
 * independently from the network layer already covered by
 * tests/lib/api/tracking.api.spec.ts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProgressResponse } from '@bingelog/shared';

const trackingApiMocks = vi.hoisted(() => ({
  getProgress: vi.fn<(trackedItemId: string) => Promise<ProgressResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useProgress resolves the mocked getProgress.
import { useProgress } from '../../../src/features/tracking/hooks/use-progress.js';

const TRACKED_ITEM_ID = '33333333-3333-4333-8333-333333333333';

const sampleShowProgress: ProgressResponse = {
  mediaType: 'show',
  watchedEpisodes: 3,
  totalEpisodes: 10,
  percent: 30,
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useProgress', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getProgress with the given trackedItemId', async () => {
    trackingApiMocks.getProgress.mockResolvedValue(sampleShowProgress);

    renderHook(() => useProgress(TRACKED_ITEM_ID), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getProgress).toHaveBeenCalledWith(TRACKED_ITEM_ID));
  });

  it('should use a query key of ["tracking", "progress", trackedItemId]', async () => {
    trackingApiMocks.getProgress.mockResolvedValue(sampleShowProgress);
    const queryClient = newQueryClient();

    renderHook(() => useProgress(TRACKED_ITEM_ID), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient.getQueryCache().find({ queryKey: ['tracking', 'progress', TRACKED_ITEM_ID] });
      expect(query).toBeDefined();
    });
  });

  it('should expose isPending while the query is in flight', () => {
    trackingApiMocks.getProgress.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useProgress(TRACKED_ITEM_ID), { wrapper: createWrapper(newQueryClient()) });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data once the query succeeds', async () => {
    trackingApiMocks.getProgress.mockResolvedValue(sampleShowProgress);

    const { result } = renderHook(() => useProgress(TRACKED_ITEM_ID), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(sampleShowProgress));
  });

  it('should expose isError when the query rejects', async () => {
    trackingApiMocks.getProgress.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useProgress(TRACKED_ITEM_ID), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('should not call getProgress when options.enabled is false', () => {
    renderHook(() => useProgress(TRACKED_ITEM_ID, { enabled: false }), { wrapper: createWrapper(newQueryClient()) });

    expect(trackingApiMocks.getProgress).not.toHaveBeenCalled();
  });

  it('should call getProgress when options.enabled is true', async () => {
    trackingApiMocks.getProgress.mockResolvedValue(sampleShowProgress);

    renderHook(() => useProgress(TRACKED_ITEM_ID, { enabled: true }), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getProgress).toHaveBeenCalledWith(TRACKED_ITEM_ID));
  });

  it('should call getProgress by default when no options are given', async () => {
    trackingApiMocks.getProgress.mockResolvedValue(sampleShowProgress);

    renderHook(() => useProgress(TRACKED_ITEM_ID), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getProgress).toHaveBeenCalledWith(TRACKED_ITEM_ID));
  });
});

/**
 * RED phase — E6 tranche 2 (page Statistiques, couche hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/stats/hooks/use-stats.ts (useStats)
 *
 * Mocking strategy: mock the `tracking.api` module (`getStats`) directly via
 * `vi.mock` + `vi.hoisted`, one level below the hook under test — mirrors
 * tests/features/tracking/use-progress.spec.tsx. Keeps this spec focused on
 * TanStack Query wiring (queryKey shape, exposed states) independently from
 * the network layer already covered by tests/lib/api/tracking.api.spec.ts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StatsResponse } from '@bingelog/shared';

const trackingApiMocks = vi.hoisted(() => ({
  getStats: vi.fn<() => Promise<StatsResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useStats resolves the mocked getStats.
import { useStats } from '../../../src/features/stats/hooks/use-stats.js';

const sampleStats: StatsResponse = {
  watchedEpisodeCount: 120,
  watchedShowCount: 8,
  watchedMovieCount: 15,
  episodesRuntimeMinutes: 5400,
  moviesRuntimeMinutes: 1800,
  totalRuntimeMinutes: 7200,
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useStats', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getStats', async () => {
    trackingApiMocks.getStats.mockResolvedValue(sampleStats);

    renderHook(() => useStats(), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getStats).toHaveBeenCalledTimes(1));
  });

  it('should use a query key of ["tracking", "stats"]', async () => {
    trackingApiMocks.getStats.mockResolvedValue(sampleStats);
    const queryClient = newQueryClient();

    renderHook(() => useStats(), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient.getQueryCache().find({ queryKey: ['tracking', 'stats'] });
      expect(query).toBeDefined();
    });
  });

  it('should expose isPending while the query is in flight', () => {
    trackingApiMocks.getStats.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useStats(), { wrapper: createWrapper(newQueryClient()) });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data once the query succeeds', async () => {
    trackingApiMocks.getStats.mockResolvedValue(sampleStats);

    const { result } = renderHook(() => useStats(), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(sampleStats));
  });

  it('should expose isError when the query rejects', async () => {
    trackingApiMocks.getStats.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useStats(), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

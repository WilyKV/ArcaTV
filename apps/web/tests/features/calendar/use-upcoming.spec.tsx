/**
 * E4 (Calendrier « À venir », hooks layer).
 *
 * Mocks the `tracking.api` module (`getUpcoming`) one level below the hook
 * under test — mirrors tests/features/stats/use-stats.spec.tsx. Keeps this
 * spec focused on TanStack Query wiring (queryKey shape, exposed states)
 * independently from the network layer covered by tracking.api.spec.ts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { UpcomingEpisodesResponse } from '@arcatv/shared';

const trackingApiMocks = vi.hoisted(() => ({
  getUpcoming: vi.fn<() => Promise<UpcomingEpisodesResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useUpcoming resolves the mocked getUpcoming.
import { useUpcoming } from '../../../src/features/calendar/hooks/use-upcoming.js';

const sampleUpcoming: UpcomingEpisodesResponse = {
  episodes: [
    {
      showTmdbId: 1399,
      showTitle: 'Game of Thrones',
      posterPath: null,
      episodeId: '11111111-1111-4111-8111-111111111111',
      seasonNumber: 8,
      episodeNumber: 3,
      title: 'The Long Night',
      airDate: '2026-08-01',
    },
  ],
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useUpcoming', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getUpcoming', async () => {
    trackingApiMocks.getUpcoming.mockResolvedValue(sampleUpcoming);

    renderHook(() => useUpcoming(), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getUpcoming).toHaveBeenCalledTimes(1));
  });

  it('should use a query key of ["tracking", "upcoming"]', async () => {
    trackingApiMocks.getUpcoming.mockResolvedValue(sampleUpcoming);
    const queryClient = newQueryClient();

    renderHook(() => useUpcoming(), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient.getQueryCache().find({ queryKey: ['tracking', 'upcoming'] });
      expect(query).toBeDefined();
    });
  });

  it('should expose isPending while the query is in flight', () => {
    trackingApiMocks.getUpcoming.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useUpcoming(), { wrapper: createWrapper(newQueryClient()) });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data once the query succeeds', async () => {
    trackingApiMocks.getUpcoming.mockResolvedValue(sampleUpcoming);

    const { result } = renderHook(() => useUpcoming(), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(sampleUpcoming));
  });

  it('should expose isError when the query rejects', async () => {
    trackingApiMocks.getUpcoming.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useUpcoming(), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

/**
 * RED phase — T5a (Module C, front, progression + marquage — couche
 * endpoints + hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/tracking/hooks/use-next-episode.ts (useNextEpisode)
 *
 * Mocking strategy: mock the `tracking.api` module (`getNextEpisode`)
 * directly via `vi.mock` + `vi.hoisted`, mirroring use-progress.spec.tsx.
 * "No next episode" is an explicit `{ episode: null }` state (HTTP 200,
 * never a 404 — see nextEpisodeResponseSchema in
 * packages/shared/src/contracts/tracking.contract.ts), so it is exercised
 * here as ordinary resolved data, not as an error path.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NextEpisodeResponse } from '@bingelog/shared';

const trackingApiMocks = vi.hoisted(() => ({
  getNextEpisode: vi.fn<(trackedItemId: string) => Promise<NextEpisodeResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useNextEpisode resolves the mocked getNextEpisode.
import { useNextEpisode } from '../../../src/features/tracking/hooks/use-next-episode.js';

const TRACKED_ITEM_ID = '33333333-3333-4333-8333-333333333333';
const NEXT_EPISODE_ID = '55555555-5555-4555-8555-555555555555';

const samplePopulatedResponse: NextEpisodeResponse = {
  episode: {
    episodeId: NEXT_EPISODE_ID,
    seasonNumber: 2,
    episodeNumber: 4,
    title: 'The Winds of Winter',
    airDate: '2016-06-26',
  },
};

const sampleNoNextEpisodeResponse: NextEpisodeResponse = { episode: null };

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useNextEpisode', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getNextEpisode with the given trackedItemId', async () => {
    trackingApiMocks.getNextEpisode.mockResolvedValue(samplePopulatedResponse);

    renderHook(() => useNextEpisode(TRACKED_ITEM_ID), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getNextEpisode).toHaveBeenCalledWith(TRACKED_ITEM_ID));
  });

  it('should use a query key of ["tracking", "next-episode", trackedItemId]', async () => {
    trackingApiMocks.getNextEpisode.mockResolvedValue(samplePopulatedResponse);
    const queryClient = newQueryClient();

    renderHook(() => useNextEpisode(TRACKED_ITEM_ID), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient.getQueryCache().find({ queryKey: ['tracking', 'next-episode', TRACKED_ITEM_ID] });
      expect(query).toBeDefined();
    });
  });

  it('should expose isPending while the query is in flight', () => {
    trackingApiMocks.getNextEpisode.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useNextEpisode(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data with a populated episode once the query succeeds', async () => {
    trackingApiMocks.getNextEpisode.mockResolvedValue(samplePopulatedResponse);

    const { result } = renderHook(() => useNextEpisode(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.data).toEqual(samplePopulatedResponse));
  });

  it('should expose { episode: null } as valid resolved data (not an error) when fully caught up', async () => {
    trackingApiMocks.getNextEpisode.mockResolvedValue(sampleNoNextEpisodeResponse);

    const { result } = renderHook(() => useNextEpisode(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ episode: null });
    expect(result.current.isError).toBe(false);
  });

  it('should expose isError when the query rejects', async () => {
    trackingApiMocks.getNextEpisode.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useNextEpisode(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('should not call getNextEpisode when options.enabled is false', () => {
    renderHook(() => useNextEpisode(TRACKED_ITEM_ID, { enabled: false }), {
      wrapper: createWrapper(newQueryClient()),
    });

    expect(trackingApiMocks.getNextEpisode).not.toHaveBeenCalled();
  });

  it('should call getNextEpisode by default when no options are given', async () => {
    trackingApiMocks.getNextEpisode.mockResolvedValue(samplePopulatedResponse);

    renderHook(() => useNextEpisode(TRACKED_ITEM_ID), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getNextEpisode).toHaveBeenCalledWith(TRACKED_ITEM_ID));
  });
});

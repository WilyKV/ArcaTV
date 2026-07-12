/**
 * RED phase — T5a (Module C, front, progression + marquage — couche
 * endpoints + hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/tracking/hooks/use-mark-season-watched.ts (useMarkSeasonWatched)
 *
 * Mocking strategy: mock the `tracking.api` module (`markSeasonWatched`)
 * directly via `vi.mock` + `vi.hoisted`, and spy on the QueryClient
 * instance's `invalidateQueries` — mirrors
 * use-mark-episode-watched.spec.tsx / use-add-tracked-item.spec.tsx. Same
 * four affected caches are expected: `['tracking', 'progress',
 * trackedItemId]`, `['tracking', 'next-episode', trackedItemId]`,
 * `['tracking', 'episodes-view', trackedItemId]`, `['library']`.
 *
 * Same T4b lesson applies: mutation state and `invalidateQueries` calls are
 * only ever asserted through `waitFor`, never read synchronously right
 * after `mutate()`.
 *
 * RED addition (tranche 3b-ii): the `episodes-view` invalidation assertion
 * below is new — the hook does not invalidate that cache yet, so marking a
 * whole season watched from the fiche's SeasonsAccordion would leave every
 * one of that season's episode checkboxes stale.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BulkMarkWatchedResponse } from '@bingelog/shared';

const trackingApiMocks = vi.hoisted(() => ({
  markSeasonWatched: vi.fn<(trackedItemId: string, seasonNumber: number) => Promise<BulkMarkWatchedResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useMarkSeasonWatched resolves the mocked markSeasonWatched.
import { useMarkSeasonWatched } from '../../../src/features/tracking/hooks/use-mark-season-watched.js';

const TRACKED_ITEM_ID = '33333333-3333-4333-8333-333333333333';

const sampleResponse: BulkMarkWatchedResponse = { markedCount: 8 };

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { mutations: { retry: false } } });
}

describe('useMarkSeasonWatched', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call markSeasonWatched with the trackedItemId and the given seasonNumber when mutate is invoked', async () => {
    trackingApiMocks.markSeasonWatched.mockResolvedValue(sampleResponse);
    const { result } = renderHook(() => useMarkSeasonWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate(2);

    await waitFor(() => expect(trackingApiMocks.markSeasonWatched).toHaveBeenCalledWith(TRACKED_ITEM_ID, 2));
  });

  it('should invalidate the progress, next-episode, episodes-view and library query caches on success', async () => {
    trackingApiMocks.markSeasonWatched.mockResolvedValue(sampleResponse);
    const queryClient = newQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useMarkSeasonWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(queryClient),
    });
    result.current.mutate(2);

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'progress', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'next-episode', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'episodes-view', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['library'] });
    });
  });

  it('should not invalidate any cache when the mutation fails', async () => {
    trackingApiMocks.markSeasonWatched.mockRejectedValue(new Error('boom'));
    const queryClient = newQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useMarkSeasonWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(queryClient),
    });
    result.current.mutate(2);

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('should expose isPending while the mutation is in flight', async () => {
    let resolveMark!: (value: BulkMarkWatchedResponse) => void;
    trackingApiMocks.markSeasonWatched.mockReturnValue(
      new Promise<BulkMarkWatchedResponse>((resolve) => {
        resolveMark = resolve;
      }),
    );
    const { result } = renderHook(() => useMarkSeasonWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    act(() => {
      result.current.mutate(2);
    });

    await waitFor(() => expect(result.current.isPending).toBe(true));

    act(() => {
      resolveMark(sampleResponse);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('should expose the markedCount via data once the mutation succeeds', async () => {
    trackingApiMocks.markSeasonWatched.mockResolvedValue(sampleResponse);
    const { result } = renderHook(() => useMarkSeasonWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate(2);

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(sampleResponse);
    expect(result.current.data?.markedCount).toBe(8);
  });

  it('should expose isError when the mutation rejects', async () => {
    trackingApiMocks.markSeasonWatched.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useMarkSeasonWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate(2);

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

/**
 * RED phase — T5a (Module C, front, progression + marquage — couche
 * endpoints + hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/tracking/hooks/use-mark-episode-watched.ts (useMarkEpisodeWatched)
 *
 * Mocking strategy: mock the `tracking.api` module (`markEpisodeWatched`)
 * directly via `vi.mock` + `vi.hoisted`, and spy on the QueryClient
 * instance's `invalidateQueries` to verify the four affected caches
 * (`['tracking', 'progress', trackedItemId]`, `['tracking', 'next-episode',
 * trackedItemId]`, `['tracking', 'episodes-view', trackedItemId]`,
 * `['library']`) are invalidated after a successful mutation — mirrors
 * tests/features/media/use-add-tracked-item.spec.tsx.
 *
 * RED addition (tranche 3b-ii): the `episodes-view` invalidation assertion
 * below is new — the hook does not invalidate that cache yet, so marking an
 * episode watched from the fiche's SeasonsAccordion would leave its
 * watched/unwatched checkboxes stale until an unrelated refetch happened to
 * occur. This is a pure addition to the existing "should invalidate ..."
 * test, not a new test, to keep the single-success-mutation assertion
 * grouped together as before.
 *
 * Lesson carried over from T4b: mutation state (`isPending`/`isSuccess`/
 * `isError`) is NEVER read synchronously right after calling `mutate()` —
 * TanStack Query notifies observers on a deferred microtask/tick. Every
 * assertion on mutation state or on `invalidateQueries` calls goes through
 * `waitFor`. The in-flight `isPending` check uses a manually-controlled
 * deferred promise (`resolveMark`) wrapped in `act(...)`, exactly like the
 * `use-add-tracked-item.spec.tsx` precedent.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { EpisodeWatchResponse, MarkEpisodeWatchedBody } from '@bingelog/shared';

const trackingApiMocks = vi.hoisted(() => ({
  markEpisodeWatched: vi.fn<
    (episodeId: string, body?: MarkEpisodeWatchedBody) => Promise<EpisodeWatchResponse>
  >(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useMarkEpisodeWatched resolves the mocked markEpisodeWatched.
import { useMarkEpisodeWatched } from '../../../src/features/tracking/hooks/use-mark-episode-watched.js';

const TRACKED_ITEM_ID = '33333333-3333-4333-8333-333333333333';
const EPISODE_ID = '44444444-4444-4444-8444-444444444444';

const sampleResponse: EpisodeWatchResponse = {
  episodeId: EPISODE_ID,
  watchedAt: new Date().toISOString(),
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { mutations: { retry: false } } });
}

describe('useMarkEpisodeWatched', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call markEpisodeWatched with only the episodeId when watchedAt is not provided', async () => {
    trackingApiMocks.markEpisodeWatched.mockResolvedValue(sampleResponse);
    const { result } = renderHook(() => useMarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate({ episodeId: EPISODE_ID });

    await waitFor(() =>
      expect(trackingApiMocks.markEpisodeWatched).toHaveBeenCalledWith(EPISODE_ID, undefined),
    );
  });

  it('should call markEpisodeWatched with { watchedAt } when a watchedAt is provided', async () => {
    trackingApiMocks.markEpisodeWatched.mockResolvedValue(sampleResponse);
    const { result } = renderHook(() => useMarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });
    const watchedAt = '2024-05-01T12:00:00.000Z';

    result.current.mutate({ episodeId: EPISODE_ID, watchedAt });

    await waitFor(() =>
      expect(trackingApiMocks.markEpisodeWatched).toHaveBeenCalledWith(EPISODE_ID, { watchedAt }),
    );
  });

  it('should invalidate the progress, next-episode, episodes-view and library query caches on success', async () => {
    trackingApiMocks.markEpisodeWatched.mockResolvedValue(sampleResponse);
    const queryClient = newQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useMarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(queryClient),
    });
    result.current.mutate({ episodeId: EPISODE_ID });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'progress', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'next-episode', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'episodes-view', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['library'] });
    });
  });

  it('should not invalidate any cache when the mutation fails', async () => {
    trackingApiMocks.markEpisodeWatched.mockRejectedValue(new Error('boom'));
    const queryClient = newQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useMarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(queryClient),
    });
    result.current.mutate({ episodeId: EPISODE_ID });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('should expose isPending while the mutation is in flight', async () => {
    let resolveMark!: (value: EpisodeWatchResponse) => void;
    trackingApiMocks.markEpisodeWatched.mockReturnValue(
      new Promise<EpisodeWatchResponse>((resolve) => {
        resolveMark = resolve;
      }),
    );
    const { result } = renderHook(() => useMarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    act(() => {
      result.current.mutate({ episodeId: EPISODE_ID });
    });

    await waitFor(() => expect(result.current.isPending).toBe(true));

    act(() => {
      resolveMark(sampleResponse);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('should expose isSuccess and the resolved data once the mutation succeeds', async () => {
    trackingApiMocks.markEpisodeWatched.mockResolvedValue(sampleResponse);
    const { result } = renderHook(() => useMarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate({ episodeId: EPISODE_ID });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(sampleResponse);
  });

  it('should expose isError when the mutation rejects', async () => {
    trackingApiMocks.markEpisodeWatched.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useMarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate({ episodeId: EPISODE_ID });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

/**
 * RED phase — tranche 3b-ii (Module « fiche série épisodes enrichie »,
 * front, intégration de SeasonsAccordion — unmark d'un épisode).
 *
 * Production code under test does NOT exist yet:
 *   - src/features/tracking/hooks/use-unmark-episode-watched.ts
 *     (useUnmarkEpisodeWatched) — the hook itself.
 *   - src/lib/api/endpoints/tracking.api.ts's `unmarkEpisodeWatched` export
 *     — the client function it calls. The backend route already exists and
 *     is documented in @bingelog/shared's tracking.contract.ts as
 *     `DELETE /api/v1/tracking/episodes/:episodeId/watched` (204 No Content,
 *     idempotent — unmarking an already-unwatched episode is a no-op). This
 *     spec mocks the whole `tracking.api.js` module (one level above the
 *     network), so it also *specifies* `unmarkEpisodeWatched`'s expected
 *     shape without needing its own dedicated client-level spec file (there
 *     is no such file/convention for any of the other tracking.api.ts
 *     exports either — they're all only proven indirectly through their
 *     hook's spec, e.g. markEpisodeWatched via use-mark-episode-watched.spec.tsx).
 *
 * Expected signatures the Green-phase developer must implement:
 *   - `unmarkEpisodeWatched(episodeId: string): Promise<void>` in
 *     tracking.api.ts, using `apiRequest` (NOT `apiRequestParsed` — the
 *     backend returns 204 No Content, and `apiRequest`'s `performRequest`
 *     already special-cases `response.status === 204` to resolve
 *     `undefined` before attempting to parse a JSON body):
 *       await apiRequest(`/tracking/episodes/${episodeId}/watched`, {
 *         auth: true,
 *         method: 'DELETE',
 *       });
 *   - `useUnmarkEpisodeWatched(trackedItemId: string)` in
 *     use-unmark-episode-watched.ts, mirroring use-mark-episode-watched.ts's
 *     shape but with a direct `episodeId: string` mutation variable (no
 *     wrapping object — there is no optional `watchedAt` for an unmark),
 *     exactly like use-mark-season-watched.ts's direct `seasonNumber`
 *     variable convention. On success it must invalidate the same four
 *     caches as useMarkEpisodeWatched: `['tracking', 'progress',
 *     trackedItemId]`, `['tracking', 'next-episode', trackedItemId]`,
 *     `['tracking', 'episodes-view', trackedItemId]`, `['library']`.
 *
 * Mocking strategy: mock the `tracking.api` module (`unmarkEpisodeWatched`)
 * directly via `vi.mock` + `vi.hoisted`, and spy on the QueryClient
 * instance's `invalidateQueries` — mirrors
 * use-mark-episode-watched.spec.tsx / use-mark-season-watched.spec.tsx
 * exactly, only the mutate variable's shape differs (a bare `episodeId`
 * string instead of an object).
 *
 * Same T4b/T5a lesson applies: mutation state and `invalidateQueries` calls
 * are only ever asserted through `waitFor`, never read synchronously right
 * after `mutate()`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const trackingApiMocks = vi.hoisted(() => ({
  unmarkEpisodeWatched: vi.fn<(episodeId: string) => Promise<void>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useUnmarkEpisodeWatched resolves the mocked unmarkEpisodeWatched.
import { useUnmarkEpisodeWatched } from '../../../src/features/tracking/hooks/use-unmark-episode-watched.js';

const TRACKED_ITEM_ID = '33333333-3333-4333-8333-333333333333';
const EPISODE_ID = '44444444-4444-4444-8444-444444444444';

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { mutations: { retry: false } } });
}

describe('useUnmarkEpisodeWatched', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call unmarkEpisodeWatched with the given episodeId when mutate is invoked', async () => {
    trackingApiMocks.unmarkEpisodeWatched.mockResolvedValue(undefined);
    const { result } = renderHook(() => useUnmarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate(EPISODE_ID);

    await waitFor(() => expect(trackingApiMocks.unmarkEpisodeWatched).toHaveBeenCalledWith(EPISODE_ID));
  });

  it('should invalidate the progress, next-episode, episodes-view and library query caches on success', async () => {
    trackingApiMocks.unmarkEpisodeWatched.mockResolvedValue(undefined);
    const queryClient = newQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useUnmarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(queryClient),
    });
    result.current.mutate(EPISODE_ID);

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'progress', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'next-episode', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tracking', 'episodes-view', TRACKED_ITEM_ID] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['library'] });
    });
  });

  it('should not invalidate any cache when the mutation fails', async () => {
    trackingApiMocks.unmarkEpisodeWatched.mockRejectedValue(new Error('boom'));
    const queryClient = newQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useUnmarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(queryClient),
    });
    result.current.mutate(EPISODE_ID);

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('should expose isPending while the mutation is in flight', async () => {
    let resolveUnmark!: (value: void) => void;
    trackingApiMocks.unmarkEpisodeWatched.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveUnmark = resolve;
      }),
    );
    const { result } = renderHook(() => useUnmarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    act(() => {
      result.current.mutate(EPISODE_ID);
    });

    await waitFor(() => expect(result.current.isPending).toBe(true));

    act(() => {
      resolveUnmark(undefined);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('should expose isSuccess once the mutation succeeds', async () => {
    trackingApiMocks.unmarkEpisodeWatched.mockResolvedValue(undefined);
    const { result } = renderHook(() => useUnmarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate(EPISODE_ID);

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('should expose isError when the mutation rejects', async () => {
    trackingApiMocks.unmarkEpisodeWatched.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useUnmarkEpisodeWatched(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    result.current.mutate(EPISODE_ID);

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

/**
 * RED phase — T3a (Module C, front, épic "Fiche série épisodes enrichie" —
 * couche données de la vue épisodes fusionnée).
 *
 * Production code under test does not exist yet:
 *   - src/features/tracking/hooks/use-show-episodes-view.ts (useShowEpisodesView)
 *   - src/lib/api/endpoints/tracking.api.ts's getShowEpisodesView export (also
 *     RED, covered separately in tests/lib/api/tracking.api.spec.ts)
 *
 * Mocking strategy: mock the `tracking.api` module (`getShowEpisodesView`)
 * directly via `vi.mock` + `vi.hoisted`, mirroring use-progress.spec.tsx /
 * use-next-episode.spec.tsx. This keeps the hook spec focused on TanStack
 * Query wiring (queryKey shape, the `enabled` gating on an *optional* id,
 * queryFn invocation, exposed states) independently from the network layer.
 *
 * Unlike useProgress/useNextEpisode (which take a required `trackedItemId:
 * string` plus an `options.enabled` escape hatch), useShowEpisodesView takes
 * `trackedItemId: string | undefined` directly and derives `enabled` from it
 * — the episodes-view screen may render before route params / the tracked
 * item lookup have resolved an id yet, so "no id" must be a first-class,
 * ergonomic disabled state rather than requiring every call site to also
 * pass `{ enabled: false }` in lockstep.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ShowEpisodesViewResponse } from '@bingelog/shared';

const trackingApiMocks = vi.hoisted(() => ({
  getShowEpisodesView: vi.fn<(trackedItemId: string) => Promise<ShowEpisodesViewResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useShowEpisodesView resolves the mocked getShowEpisodesView.
import { useShowEpisodesView } from '../../../src/features/tracking/hooks/use-show-episodes-view.js';

const TRACKED_ITEM_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_TRACKED_ITEM_ID = '99999999-9999-4999-8999-999999999999';

const sampleShowEpisodesView: ShowEpisodesViewResponse = {
  seasons: [
    {
      seasonNumber: 1,
      watchedCount: 2,
      totalCount: 2,
      isComplete: true,
      episodes: [
        {
          episodeId: '66666666-6666-4666-8666-666666666666',
          episodeNumber: 1,
          title: 'Winter Is Coming',
          airDate: '2011-04-17',
          watched: true,
        },
        {
          episodeId: '77777777-7777-4777-8777-777777777777',
          episodeNumber: 2,
          title: 'The Kingsroad',
          airDate: '2011-04-24',
          watched: true,
        },
      ],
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

describe('useShowEpisodesView', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getShowEpisodesView with the given trackedItemId when it is defined', async () => {
    trackingApiMocks.getShowEpisodesView.mockResolvedValue(sampleShowEpisodesView);

    renderHook(() => useShowEpisodesView(TRACKED_ITEM_ID), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getShowEpisodesView).toHaveBeenCalledWith(TRACKED_ITEM_ID));
  });

  it('should use a query key of ["tracking", "episodes-view", trackedItemId]', async () => {
    trackingApiMocks.getShowEpisodesView.mockResolvedValue(sampleShowEpisodesView);
    const queryClient = newQueryClient();

    renderHook(() => useShowEpisodesView(TRACKED_ITEM_ID), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient
        .getQueryCache()
        .find({ queryKey: ['tracking', 'episodes-view', TRACKED_ITEM_ID] });
      expect(query).toBeDefined();
    });
  });

  it('should use a distinct query key per trackedItemId, isolating each show\'s cache entry', async () => {
    trackingApiMocks.getShowEpisodesView.mockResolvedValue(sampleShowEpisodesView);
    const queryClient = newQueryClient();

    renderHook(() => useShowEpisodesView(TRACKED_ITEM_ID), { wrapper: createWrapper(queryClient) });
    renderHook(() => useShowEpisodesView(OTHER_TRACKED_ITEM_ID), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const first = queryClient.getQueryCache().find({ queryKey: ['tracking', 'episodes-view', TRACKED_ITEM_ID] });
      const second = queryClient
        .getQueryCache()
        .find({ queryKey: ['tracking', 'episodes-view', OTHER_TRACKED_ITEM_ID] });
      expect(first).toBeDefined();
      expect(second).toBeDefined();
      expect(first).not.toBe(second);
    });
    expect(trackingApiMocks.getShowEpisodesView).toHaveBeenCalledWith(TRACKED_ITEM_ID);
    expect(trackingApiMocks.getShowEpisodesView).toHaveBeenCalledWith(OTHER_TRACKED_ITEM_ID);
  });

  it('should not call getShowEpisodesView when trackedItemId is undefined', () => {
    renderHook(() => useShowEpisodesView(undefined), { wrapper: createWrapper(newQueryClient()) });

    expect(trackingApiMocks.getShowEpisodesView).not.toHaveBeenCalled();
  });

  it('should expose the query as disabled (not pending forever with no fetch in flight) when trackedItemId is undefined', () => {
    const { result } = renderHook(() => useShowEpisodesView(undefined), {
      wrapper: createWrapper(newQueryClient()),
    });

    expect(result.current.fetchStatus).toBe('idle');
    expect(result.current.isPending).toBe(true);
  });

  it('should expose isPending while the query is in flight for a defined trackedItemId', () => {
    trackingApiMocks.getShowEpisodesView.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useShowEpisodesView(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    expect(result.current.isPending).toBe(true);
    expect(result.current.fetchStatus).toBe('fetching');
  });

  it('should expose the resolved seasons once the query succeeds', async () => {
    trackingApiMocks.getShowEpisodesView.mockResolvedValue(sampleShowEpisodesView);

    const { result } = renderHook(() => useShowEpisodesView(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.data).toEqual(sampleShowEpisodesView));
  });

  it('should expose isError when the query rejects', async () => {
    trackingApiMocks.getShowEpisodesView.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useShowEpisodesView(TRACKED_ITEM_ID), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('should start calling getShowEpisodesView once trackedItemId transitions from undefined to defined across a re-render', async () => {
    trackingApiMocks.getShowEpisodesView.mockResolvedValue(sampleShowEpisodesView);
    const queryClient = newQueryClient();

    const { rerender } = renderHook(({ id }: { id: string | undefined }) => useShowEpisodesView(id), {
      wrapper: createWrapper(queryClient),
      initialProps: { id: undefined as string | undefined },
    });

    expect(trackingApiMocks.getShowEpisodesView).not.toHaveBeenCalled();

    rerender({ id: TRACKED_ITEM_ID });

    await waitFor(() => expect(trackingApiMocks.getShowEpisodesView).toHaveBeenCalledWith(TRACKED_ITEM_ID));
  });
});

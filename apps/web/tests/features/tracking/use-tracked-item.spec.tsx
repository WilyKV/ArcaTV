/**
 * useTrackedItemByTmdb — resolves a fiche's tracked-library entry by
 * (mediaType, tmdbId).
 *
 * The hook is now a thin wrapper over the storage facade's
 * `getTrackedItemByTmdb` (the local-first O(1) store read + single catalog
 * summary request, or the cloud paginated fallback, live there — audit
 * infra-cost #2). So this spec mocks the FACADE, and asserts the hook's own
 * contract: it forwards (tmdbId, mediaType), keys the query by BOTH so a movie
 * and a show sharing a numeric TMDB id never share a cache entry (audit
 * correctness #3), and propagates data/null/error. The pagination and
 * store-lookup behaviour is covered where it now lives:
 * tests/lib/api/tracking.storage.spec.ts and tests/lib/storage/tracking-local.spec.ts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type LibraryItem } from '@arcatv/shared';

const storageMocks = vi.hoisted(() => ({
  getTrackedItemByTmdb: vi.fn<(tmdbId: number, mediaType: 'show' | 'movie') => Promise<LibraryItem | null>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.storage.js', () => storageMocks);

// Imported after the mock so the hook resolves the mocked facade.
import { useTrackedItemByTmdb } from '../../../src/features/tracking/hooks/use-tracked-item.js';

const matchingItem: LibraryItem = {
  trackedItemId: '33333333-3333-4333-8333-333333333333',
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Game of Thrones',
  posterPath: '/poster.jpg',
  status: TrackStatus.WATCHING,
  effectiveStatus: TrackStatus.WATCHING,
  rating: null,
  progress: { mediaType: 'show', watchedEpisodes: 3, totalEpisodes: 10, percent: 30 },
  updatedAt: new Date().toISOString(),
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useTrackedItemByTmdb', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('forwards (tmdbId, mediaType) to the storage facade', async () => {
    storageMocks.getTrackedItemByTmdb.mockResolvedValue(matchingItem);

    renderHook(() => useTrackedItemByTmdb(1399, 'show'), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(storageMocks.getTrackedItemByTmdb).toHaveBeenCalledWith(1399, 'show'));
  });

  it('keys the query by ["library", "by-tmdb", mediaType, tmdbId] (mediaType-scoped)', async () => {
    storageMocks.getTrackedItemByTmdb.mockResolvedValue(matchingItem);
    const queryClient = newQueryClient();

    renderHook(() => useTrackedItemByTmdb(1399, 'show'), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(queryClient.getQueryCache().find({ queryKey: ['library', 'by-tmdb', 'show', 1399] })).toBeDefined();
    });
  });

  it('does not share a cache entry between a movie and a show of the same tmdbId', async () => {
    storageMocks.getTrackedItemByTmdb.mockResolvedValue(null);
    const queryClient = newQueryClient();

    renderHook(() => useTrackedItemByTmdb(777, 'show'), { wrapper: createWrapper(queryClient) });
    renderHook(() => useTrackedItemByTmdb(777, 'movie'), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(queryClient.getQueryCache().find({ queryKey: ['library', 'by-tmdb', 'show', 777] })).toBeDefined();
      expect(queryClient.getQueryCache().find({ queryKey: ['library', 'by-tmdb', 'movie', 777] })).toBeDefined();
    });
  });

  it('resolves to the LibraryItem the facade returns', async () => {
    storageMocks.getTrackedItemByTmdb.mockResolvedValue(matchingItem);

    const { result } = renderHook(() => useTrackedItemByTmdb(1399, 'show'), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(matchingItem));
  });

  it('resolves to null when the facade returns null', async () => {
    storageMocks.getTrackedItemByTmdb.mockResolvedValue(null);

    const { result } = renderHook(() => useTrackedItemByTmdb(1399, 'show'), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it('exposes isError when the facade rejects', async () => {
    storageMocks.getTrackedItemByTmdb.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useTrackedItemByTmdb(1399, 'show'), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

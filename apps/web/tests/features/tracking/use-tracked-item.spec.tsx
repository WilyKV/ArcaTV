/**
 * RED phase — T5a (Module C, front, progression + marquage — couche
 * endpoints + hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/tracking/hooks/use-tracked-item.ts (useTrackedItemByTmdb)
 *
 * Purpose: resolve a `trackedItemId` (needed by useProgress/useNextEpisode/
 * useMarkEpisodeWatched/useMarkSeasonWatched) from a `tmdbId` (what a fiche
 * média page — src/features/media/{Show,Movie}FichePage.tsx — actually has
 * in hand). Implemented as a thin client-side lookup over `getLibrary`
 * rather than a dedicated backend endpoint.
 *
 * Mocking strategy: mock the `tracking.api` module (`getLibrary`) directly
 * via `vi.mock` + `vi.hoisted`, mirroring use-library.spec.tsx.
 *
 * Deliberate query key choice under test: `['library', 'by-tmdb', tmdbId]`
 * shares the `['library']` prefix with useLibrary's own query key so that
 * the `['library']` invalidation already performed by
 * useMarkEpisodeWatched/useMarkSeasonWatched/useAddTrackedItem also
 * invalidates this lookup (TanStack Query invalidates by query-key prefix
 * match) — without that shared prefix, a freshly-tracked item or a status
 * change would not be reflected here.
 *
 * Documented limitation under test: this hook inspects only the first page
 * of up to 100 tracked items (`getLibrary({ pageSize: 100 })`) — it never
 * paginates further, even when `totalPages > 1`. A user with more than 100
 * tracked items could have a tmdbId that resolves to `null` here even
 * though the item exists on a later page. Acceptable for v1 given the
 * expected library sizes; a dedicated by-tmdb lookup endpoint would remove
 * this limitation if it ever becomes a real problem.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type LibraryItem, type LibraryQuery, type LibraryResponse } from '@arcatv/shared';

const trackingApiMocks = vi.hoisted(() => ({
  getLibrary: vi.fn<(query: Partial<LibraryQuery>) => Promise<LibraryResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useTrackedItemByTmdb resolves the mocked getLibrary.
import { useTrackedItemByTmdb } from '../../../src/features/tracking/hooks/use-tracked-item.js';

const matchingItem: LibraryItem = {
  trackedItemId: '33333333-3333-4333-8333-333333333333',
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Game of Thrones',
  posterPath: '/poster.jpg',
  status: TrackStatus.WATCHING,
  // Required LibraryItem field (derived "Terminé" status); mirrors status.
  effectiveStatus: TrackStatus.WATCHING,
  // Required field of the extended LibraryItem contract (library overhaul v2);
  // neutral default, no test asserts on the rating value.
  rating: null,
  progress: { mediaType: 'show', watchedEpisodes: 3, totalEpisodes: 10, percent: 30 },
  updatedAt: new Date().toISOString(),
};

const otherItem: LibraryItem = {
  trackedItemId: '66666666-6666-4666-8666-666666666666',
  mediaType: 'movie',
  tmdbId: 603,
  title: 'The Matrix',
  posterPath: '/matrix.jpg',
  status: TrackStatus.COMPLETED,
  effectiveStatus: TrackStatus.COMPLETED,
  rating: null,
  progress: { mediaType: 'movie', status: TrackStatus.COMPLETED },
  updatedAt: new Date().toISOString(),
};

function libraryResponse(items: LibraryItem[], totalPages = 1): LibraryResponse {
  return { page: 1, pageSize: 100, totalItems: items.length, totalPages, items };
}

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

  it('should call getLibrary for page 1 with pageSize 100', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(libraryResponse([matchingItem, otherItem]));

    renderHook(() => useTrackedItemByTmdb(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(trackingApiMocks.getLibrary).toHaveBeenCalledWith({ page: 1, pageSize: 100 }));
  });

  it('should use a query key of ["library", "by-tmdb", tmdbId]', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(libraryResponse([matchingItem]));
    const queryClient = newQueryClient();

    renderHook(() => useTrackedItemByTmdb(1399), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient.getQueryCache().find({ queryKey: ['library', 'by-tmdb', 1399] });
      expect(query).toBeDefined();
    });
  });

  it('should resolve to the matching LibraryItem when one is present in the first page', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(libraryResponse([otherItem, matchingItem]));

    const { result } = renderHook(() => useTrackedItemByTmdb(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(matchingItem));
  });

  it('should resolve to null when no item in the first page matches the given tmdbId', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(libraryResponse([otherItem]));

    const { result } = renderHook(() => useTrackedItemByTmdb(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it('should resolve to null when the library is empty', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(libraryResponse([]));

    const { result } = renderHook(() => useTrackedItemByTmdb(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it('should expose isError when the underlying getLibrary call rejects', async () => {
    trackingApiMocks.getLibrary.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useTrackedItemByTmdb(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('paginates through every page to find an item that is not on page 1', async () => {
    // Page 1 has only otherItem (+ totalPages 3); the target is on a later page.
    trackingApiMocks.getLibrary
      .mockResolvedValueOnce(libraryResponse([otherItem], 3))
      .mockResolvedValueOnce(libraryResponse([], 3))
      .mockResolvedValueOnce(libraryResponse([matchingItem], 3));

    const { result } = renderHook(() => useTrackedItemByTmdb(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(matchingItem));
    expect(trackingApiMocks.getLibrary).toHaveBeenCalledWith({ page: 1, pageSize: 100 });
    expect(trackingApiMocks.getLibrary).toHaveBeenCalledWith({ page: 2, pageSize: 100 });
    expect(trackingApiMocks.getLibrary).toHaveBeenCalledWith({ page: 3, pageSize: 100 });
  });

  it('resolves to null (after scanning all pages) when the item exists nowhere', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(libraryResponse([otherItem], 2));

    const { result } = renderHook(() => useTrackedItemByTmdb(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });
});

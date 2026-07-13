/**
 * RED phase — T6a (Module C, front, FAVORIS — couche hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/favorites/hooks/use-favorites.ts
 *     (useFavorites, useFavoriteByTmdb, useAddFavorite, useRemoveFavorite)
 *
 * Mocking strategy: mock the `favorites.api` module (`listFavorites`,
 * `addFavorite`, `removeFavorite`) directly via `vi.mock` + `vi.hoisted`,
 * one level below the hooks under test — mirrors
 * tests/features/library/use-library.spec.tsx (query hook) and
 * tests/features/tracking/use-mark-episode-watched.spec.tsx (mutation hook).
 *
 * Design imposed by these tests (documented for the developer):
 *   - useFavorites() is a plain useQuery wrapper: queryKey ['favorites'],
 *     queryFn listFavorites.
 *   - useFavoriteByTmdb(tmdbId) is built ON TOP OF useFavorites() (same
 *     ['favorites'] cache — NOT a separate queryKey/network round-trip) and
 *     derives a single value: `data` is `undefined` while the underlying
 *     favorites query is pending, otherwise the item whose tmdbId matches,
 *     or `null` when none matches. This is asserted below by checking that
 *     mounting both useFavorites() and useFavoriteByTmdb() together under the
 *     same QueryClient only triggers ONE call to listFavorites (cache reuse).
 *   - useAddFavorite() / useRemoveFavorite() are useMutation wrappers over
 *     addFavorite/removeFavorite that invalidate the ['favorites'] query
 *     cache onSuccess.
 *
 * Lesson carried over from T5a: mutation state is NEVER read synchronously
 * right after calling `mutate()` — every assertion on mutation state or on
 * `invalidateQueries` goes through `waitFor`. The in-flight `isPending`
 * check uses a manually-controlled deferred promise wrapped in `act(...)`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AddFavorite, FavoriteResponse, ListFavoritesResponse } from '@arcatv/shared';

const favoritesApiMocks = vi.hoisted(() => ({
  listFavorites: vi.fn<() => Promise<ListFavoritesResponse>>(),
  addFavorite: vi.fn<(input: AddFavorite) => Promise<FavoriteResponse>>(),
  removeFavorite: vi.fn<(favoriteId: string) => Promise<void>>(),
}));

vi.mock('../../../src/lib/api/endpoints/favorites.api.js', () => favoritesApiMocks);

// Imported after the mock above so the hooks resolve the mocked favorites.api.
import {
  useAddFavorite,
  useFavoriteByTmdb,
  useFavorites,
  useRemoveFavorite,
} from '../../../src/features/favorites/hooks/use-favorites.js';
import { storageModeStore } from '../../../src/lib/storage/storage-mode.js';

const showFavorite: FavoriteResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Game of Thrones',
  posterPath: '/poster.jpg',
  createdAt: new Date().toISOString(),
};

const movieFavorite: FavoriteResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  mediaType: 'movie',
  tmdbId: 603,
  title: 'The Matrix',
  posterPath: null,
  createdAt: new Date().toISOString(),
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

describe('use-favorites', () => {
  beforeEach(() => {
    // The hooks route through the favorites.storage facade; pin the cloud
    // strategy so these assertions exercise the mocked favorites.api client.
    storageModeStore.set('cloud', '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d');
  });

  afterEach(() => {
    vi.clearAllMocks();
    storageModeStore.clear();
  });

  describe('useFavorites', () => {
    it('should call listFavorites and expose the resolved items', async () => {
      favoritesApiMocks.listFavorites.mockResolvedValue({ items: [showFavorite, movieFavorite] });

      const { result } = renderHook(() => useFavorites(), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.data).toEqual({ items: [showFavorite, movieFavorite] }));
    });

    it('should expose isPending while the query is in flight', () => {
      favoritesApiMocks.listFavorites.mockReturnValue(new Promise(() => {}));

      const { result } = renderHook(() => useFavorites(), { wrapper: createWrapper(newQueryClient()) });

      expect(result.current.isPending).toBe(true);
    });

    it('should expose isError when the query rejects', async () => {
      favoritesApiMocks.listFavorites.mockRejectedValue(new Error('network error'));

      const { result } = renderHook(() => useFavorites(), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.isError).toBe(true));
    });

    it('should use the ["favorites"] query key', async () => {
      favoritesApiMocks.listFavorites.mockResolvedValue({ items: [] });
      const queryClient = newQueryClient();

      renderHook(() => useFavorites(), { wrapper: createWrapper(queryClient) });

      await waitFor(() => {
        expect(queryClient.getQueryCache().find({ queryKey: ['favorites'] })).toBeDefined();
      });
    });
  });

  describe('useFavoriteByTmdb', () => {
    it('should return the FavoriteResponse whose tmdbId matches', async () => {
      favoritesApiMocks.listFavorites.mockResolvedValue({ items: [showFavorite, movieFavorite] });

      const { result } = renderHook(() => useFavoriteByTmdb(603), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.data).toEqual(movieFavorite));
    });

    it('should return null when no favorite matches the given tmdbId', async () => {
      favoritesApiMocks.listFavorites.mockResolvedValue({ items: [showFavorite] });

      const { result } = renderHook(() => useFavoriteByTmdb(999), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.isPending).toBe(false));
      expect(result.current.data).toBeNull();
    });

    it('should reuse the ["favorites"] cache instead of issuing a second network call', async () => {
      favoritesApiMocks.listFavorites.mockResolvedValue({ items: [showFavorite] });
      const queryClient = newQueryClient();

      renderHook(
        () => {
          useFavorites();
          return useFavoriteByTmdb(1399);
        },
        { wrapper: createWrapper(queryClient) },
      );

      await waitFor(() => expect(favoritesApiMocks.listFavorites).toHaveBeenCalled());
      expect(favoritesApiMocks.listFavorites).toHaveBeenCalledTimes(1);
    });
  });

  describe('useAddFavorite', () => {
    it('should call addFavorite with the given input when mutate is invoked', async () => {
      favoritesApiMocks.addFavorite.mockResolvedValue(showFavorite);
      const { result } = renderHook(() => useAddFavorite(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

      await waitFor(() =>
        expect(favoritesApiMocks.addFavorite).toHaveBeenCalledWith({ tmdbId: 1399, mediaType: 'show' }),
      );
    });

    it('should invalidate the ["favorites"] query cache on success', async () => {
      favoritesApiMocks.addFavorite.mockResolvedValue(showFavorite);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useAddFavorite(), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['favorites'] }));
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      favoritesApiMocks.addFavorite.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useAddFavorite(), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('should expose isPending while the mutation is in flight', async () => {
      let resolveAdd!: (value: FavoriteResponse) => void;
      favoritesApiMocks.addFavorite.mockReturnValue(
        new Promise<FavoriteResponse>((resolve) => {
          resolveAdd = resolve;
        }),
      );
      const { result } = renderHook(() => useAddFavorite(), { wrapper: createWrapper(newQueryClient()) });

      act(() => {
        result.current.mutate({ tmdbId: 1399, mediaType: 'show' });
      });

      await waitFor(() => expect(result.current.isPending).toBe(true));

      act(() => {
        resolveAdd(showFavorite);
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });

    it('should expose isSuccess and the resolved data once the mutation succeeds', async () => {
      favoritesApiMocks.addFavorite.mockResolvedValue(showFavorite);
      const { result } = renderHook(() => useAddFavorite(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toEqual(showFavorite);
    });

    it('should expose isError when the mutation rejects', async () => {
      favoritesApiMocks.addFavorite.mockRejectedValue(new Error('boom'));
      const { result } = renderHook(() => useAddFavorite(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

      await waitFor(() => expect(result.current.isError).toBe(true));
    });
  });

  describe('useRemoveFavorite', () => {
    const FAVORITE_ID = '11111111-1111-4111-8111-111111111111';

    it('should call removeFavorite with the given favoriteId when mutate is invoked', async () => {
      favoritesApiMocks.removeFavorite.mockResolvedValue(undefined);
      const { result } = renderHook(() => useRemoveFavorite(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(FAVORITE_ID);

      await waitFor(() => expect(favoritesApiMocks.removeFavorite).toHaveBeenCalledWith(FAVORITE_ID));
    });

    it('should invalidate the ["favorites"] query cache on success', async () => {
      favoritesApiMocks.removeFavorite.mockResolvedValue(undefined);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRemoveFavorite(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(FAVORITE_ID);

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['favorites'] }));
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      favoritesApiMocks.removeFavorite.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRemoveFavorite(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(FAVORITE_ID);

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('should expose isPending while the mutation is in flight', async () => {
      let resolveRemove!: () => void;
      favoritesApiMocks.removeFavorite.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveRemove = resolve;
        }),
      );
      const { result } = renderHook(() => useRemoveFavorite(), { wrapper: createWrapper(newQueryClient()) });

      act(() => {
        result.current.mutate(FAVORITE_ID);
      });

      await waitFor(() => expect(result.current.isPending).toBe(true));

      act(() => {
        resolveRemove();
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });

    it('should expose isSuccess once the mutation succeeds', async () => {
      favoritesApiMocks.removeFavorite.mockResolvedValue(undefined);
      const { result } = renderHook(() => useRemoveFavorite(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(FAVORITE_ID);

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });

    it('should expose isError when the mutation rejects', async () => {
      favoritesApiMocks.removeFavorite.mockRejectedValue(new Error('boom'));
      const { result } = renderHook(() => useRemoveFavorite(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(FAVORITE_ID);

      await waitFor(() => expect(result.current.isError).toBe(true));
    });
  });
});

import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';

import type { AddFavorite, FavoriteResponse, ListFavoritesResponse } from '@arcatv/shared';

import { addFavorite, listFavorites, removeFavorite } from '../../../lib/api/endpoints/favorites.storage.js';

export function useFavorites(): UseQueryResult<ListFavoritesResponse> {
  return useQuery({ queryKey: ['favorites'], queryFn: listFavorites });
}

export interface UseFavoriteByTmdbResult {
  readonly data: FavoriteResponse | null | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

/**
 * Built on top of `useFavorites()` — same `['favorites']` cache entry, never
 * a second network round-trip. `data` stays `undefined` while the underlying
 * query is pending, then becomes the matching item or `null`.
 */
export function useFavoriteByTmdb(tmdbId: number): UseFavoriteByTmdbResult {
  const favorites = useFavorites();

  const data =
    favorites.data === undefined ? undefined : (favorites.data.items.find((item) => item.tmdbId === tmdbId) ?? null);

  return { data, isPending: favorites.isPending, isError: favorites.isError, error: favorites.error };
}

export function useAddFavorite(): UseMutationResult<FavoriteResponse, Error, AddFavorite> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: AddFavorite) => addFavorite(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['favorites'] });
    },
  });
}

export function useRemoveFavorite(): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (favoriteId: string) => removeFavorite(favoriteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['favorites'] });
    },
  });
}

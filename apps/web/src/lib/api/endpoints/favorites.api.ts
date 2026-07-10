import {
  favoriteResponseSchema,
  listFavoritesResponseSchema,
  type AddFavorite,
  type FavoriteResponse,
  type ListFavoritesResponse,
} from '@bingelog/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

export async function listFavorites(): Promise<ListFavoritesResponse> {
  return apiRequestParsed(listFavoritesResponseSchema, '/favorites', { auth: true });
}

export async function addFavorite(input: AddFavorite): Promise<FavoriteResponse> {
  return apiRequestParsed(favoriteResponseSchema, '/favorites', { auth: true, method: 'POST', body: input });
}

export async function removeFavorite(favoriteId: string): Promise<void> {
  await apiRequest(`/favorites/${favoriteId}`, { auth: true, method: 'DELETE' });
}

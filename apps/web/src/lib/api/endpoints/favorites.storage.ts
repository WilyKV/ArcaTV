/**
 * Favorites storage facade — the Strategy switch between the cloud and local
 * favorites implementations. Feature hooks (use-favorites.ts) call this module
 * instead of favorites.api directly, so the same UI works identically whether
 * the signed-in user is cloud-backed (admin/subscriber) or local-first (free).
 *
 * The active strategy is read from storageModeStore, set once by AuthContext
 * from the server-derived `me.cloudEnabled` flag:
 *   - `'cloud'` → delegate to favorites.api (server + Postgres).
 *   - `'local'` → delegate to favorites-local-store (this browser's localStorage,
 *     namespaced by the current userId).
 *
 * favorites.api stays a pure cloud client (its own contract test still covers
 * it); this facade only routes.
 */
import type { AddFavorite, FavoriteResponse, ListFavoritesResponse } from '@arcatv/shared';

import { storageModeStore } from '../../storage/storage-mode.js';
import {
  addLocalFavorite,
  listLocalFavorites,
  removeLocalFavorite,
} from '../../storage/local/favorites-local-store.js';
import { addFavorite as addCloudFavorite, listFavorites as listCloudFavorites, removeFavorite as removeCloudFavorite } from './favorites.api.js';

// Fallback namespace for the theoretical case where the local strategy is
// active before AuthContext has recorded a userId. Favorites are an
// authenticated-only feature, so in practice a real userId is always present.
const ANONYMOUS_USER_ID = 'anonymous';

export function listFavorites(): Promise<ListFavoritesResponse> {
  const { mode, userId } = storageModeStore.get();
  return mode === 'local' ? listLocalFavorites(userId ?? ANONYMOUS_USER_ID) : listCloudFavorites();
}

export function addFavorite(input: AddFavorite): Promise<FavoriteResponse> {
  const { mode, userId } = storageModeStore.get();
  return mode === 'local' ? addLocalFavorite(userId ?? ANONYMOUS_USER_ID, input) : addCloudFavorite(input);
}

export function removeFavorite(favoriteId: string): Promise<void> {
  const { mode, userId } = storageModeStore.get();
  return mode === 'local' ? removeLocalFavorite(userId ?? ANONYMOUS_USER_ID, favoriteId) : removeCloudFavorite(favoriteId);
}

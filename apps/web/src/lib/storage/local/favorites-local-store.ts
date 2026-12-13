/**
 * Local-First favorites strategy (browser side) — the `'local'` counterpart of
 * the cloud favorites.api. For a free (non-cloudEnabled) user, favorites are
 * persisted in localStorage, namespaced per userId so a shared browser never
 * leaks one account's library into another.
 *
 * The wire `FavoriteResponse` is enriched with the catalog title/posterPath.
 * On the cloud path the server fills these via a Prisma include; here we
 * resolve them from the catalog API at write time (the client only knows the
 * favorite as {tmdbId, mediaType}). Reads never touch the network — the
 * enriched snapshot is stored alongside the favorite.
 *
 * Idempotence mirrors the cloud contract (ADR-0010): one favorite per
 * (mediaType, tmdbId); re-adding returns the existing one without a duplicate
 * and without a second catalog round-trip.
 */
import type { AddFavorite, FavoriteResponse, ListFavoritesResponse } from '@arcatv/shared';

import { getMovie, getShow } from '../../api/endpoints/catalog.api.js';

const STORAGE_PREFIX = 'arcatv:favorites:';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

function readAll(userId: string): FavoriteResponse[] {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FavoriteResponse[]) : [];
  } catch {
    return [];
  }
}

function writeAll(userId: string, items: FavoriteResponse[]): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(items));
}

async function resolveTitleAndPoster(
  input: AddFavorite,
): Promise<{ title: string; posterPath: string | null }> {
  if (input.mediaType === 'show') {
    const { show } = await getShow(input.tmdbId);
    return { title: show.title, posterPath: show.posterPath };
  }
  const { movie } = await getMovie(input.tmdbId);
  return { title: movie.title, posterPath: movie.posterPath };
}

export function listLocalFavorites(userId: string): Promise<ListFavoritesResponse> {
  return Promise.resolve({ items: readAll(userId) });
}

export async function addLocalFavorite(userId: string, input: AddFavorite): Promise<FavoriteResponse> {
  const existingItems = readAll(userId);
  const existing = existingItems.find(
    (item) => item.mediaType === input.mediaType && item.tmdbId === input.tmdbId,
  );
  if (existing !== undefined) return existing;

  const { title, posterPath } = await resolveTitleAndPoster(input);
  const favorite: FavoriteResponse = {
    id: crypto.randomUUID(),
    mediaType: input.mediaType,
    tmdbId: input.tmdbId,
    title,
    posterPath,
    createdAt: new Date().toISOString(),
  };

  writeAll(userId, [...existingItems, favorite]);
  return favorite;
}

export function removeLocalFavorite(userId: string, favoriteId: string): Promise<void> {
  const remaining = readAll(userId).filter((item) => item.id !== favoriteId);
  writeAll(userId, remaining);
  return Promise.resolve();
}

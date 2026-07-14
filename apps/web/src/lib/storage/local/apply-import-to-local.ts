/**
 * Writes a server-resolved import payload (POST /import/resolve-local) into the
 * caller's on-device stores. This is the "sink" of the Local-First import: the
 * server does the parsing + TMDB resolution, this applies the tmdbId-keyed
 * result to favorites / tracking / ratings / lists exactly as if the user had
 * performed each action by hand.
 *
 * Favorites and list items are enriched with title/poster via the catalog at
 * write time (same as their manual add paths); a catalog failure for a single
 * item is swallowed so one bad entry never aborts the whole import.
 */
import type { ResolveLocalImportResponse } from '@arcatv/shared';

import { addLocalFavorite } from './favorites-local-store.js';
import { addLocalListItem, createLocalList, listLocalLists } from './lists-local-store.js';
import { upsertLocalRating } from './ratings-local-store.js';
import { makeLocalEpisodeId } from './tracking/episode-id.js';
import * as tracking from './tracking/tracking-local-store.js';

async function ensureListId(userId: string, name: string): Promise<string> {
  try {
    return (await createLocalList(userId, { name })).id;
  } catch {
    // Duplicate name (or any create failure): reuse the existing list by name.
    const normalized = name.trim().toLowerCase();
    const existing = (await listLocalLists(userId)).items.find(
      (list) => list.name.trim().toLowerCase() === normalized,
    );
    if (existing === undefined) throw new Error(`Could not create or find list "${name}"`);
    return existing.id;
  }
}

export async function applyImportToLocal(userId: string, payload: ResolveLocalImportResponse): Promise<void> {
  const now = new Date().toISOString();

  for (const show of payload.trackedShows) {
    const item = tracking.addItem(userId, { mediaType: 'show', tmdbId: show.tmdbId, status: show.status, now });
    tracking.updateItemStatus(userId, item.id, show.status, now);
  }

  for (const movie of payload.trackedMovies) {
    const item = tracking.addItem(userId, { mediaType: 'movie', tmdbId: movie.tmdbId, status: movie.status, now });
    tracking.updateItemStatus(userId, item.id, movie.status, now);
  }

  for (const watch of payload.episodeWatches) {
    const episodeId = makeLocalEpisodeId({
      showTmdbId: watch.showTmdbId,
      seasonNumber: watch.seasonNumber,
      episodeNumber: watch.episodeNumber,
    });
    tracking.markWatched(userId, episodeId, watch.watchedAt);
  }

  for (const rating of payload.ratings) {
    await upsertLocalRating(userId, { targetType: rating.targetType, tmdbId: rating.tmdbId, score: rating.score });
  }

  for (const favorite of payload.favorites) {
    try {
      await addLocalFavorite(userId, { tmdbId: favorite.tmdbId, mediaType: favorite.mediaType });
    } catch {
      // Skip a single favorite whose catalog enrichment failed.
    }
  }

  for (const list of payload.lists) {
    let listId: string;
    try {
      listId = await ensureListId(userId, list.name);
    } catch {
      continue;
    }
    for (const item of list.items) {
      try {
        await addLocalListItem(userId, listId, { tmdbId: item.tmdbId, mediaType: item.mediaType });
      } catch {
        // Skip a single list item whose catalog enrichment failed.
      }
    }
  }
}

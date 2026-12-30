import { countMarathonViewing, MAX_CATALOG_SUMMARY_IDS, TrackStatus, type CatalogSummaryResponse, type ListItemResponse } from '@arcatv/shared';

import { getCatalogSummary } from '../../api/endpoints/catalog.api.js';
import { makeLocalEpisodeId } from './tracking/episode-id.js';
import { deriveEffectiveStatus } from './tracking/tracking-policies.js';
import { listItems, watchedEpisodeIdSet } from './tracking/tracking-local-store.js';

export async function withLocalListViewing(userId: string, items: ListItemResponse[]): Promise<ListItemResponse[]> {
  if (items.length === 0) return items;

  const shows = new Set<number>();
  const movies = new Set<number>();
  for (const item of items) {
    (item.mediaType === 'show' ? shows : movies).add(item.tmdbId);
  }
  // The catalog sees only media IDs. Watch marks and status stay on-device.
  let catalog: CatalogSummaryResponse;
  try {
    catalog = await getCatalogSummary([...shows].slice(0, MAX_CATALOG_SUMMARY_IDS), [...movies].slice(0, MAX_CATALOG_SUMMARY_IDS));
  } catch {
    catalog = { shows: [], movies: [] };
  }
  const showMetadata = new Map(catalog.shows.map((show) => [show.tmdbId, show]));
  const movieMetadata = new Map(catalog.movies.map((movie) => [movie.tmdbId, movie]));
  const tracking = new Map(listItems(userId).map((item) => [`${item.mediaType}:${item.tmdbId}`, item]));
  const watched = watchedEpisodeIdSet(userId);
  const today = new Date().toISOString().slice(0, 10);

  return items.map((item) => {
    const tracked = tracking.get(`${item.mediaType}:${item.tmdbId}`);
    const storedStatus = tracked?.status ?? TrackStatus.PLANNED;
    if (item.mediaType === 'movie') {
      const viewing = countMarathonViewing([{
        runtimeMinutes: movieMetadata.get(item.tmdbId)?.runtimeMinutes ?? null,
        watched: storedStatus === TrackStatus.COMPLETED,
      }]);
      return { ...item, viewing: { ...viewing, status: storedStatus } };
    }

    const show = showMetadata.get(item.tmdbId);
    if (!show) return item;
    const episodes = show.episodes.filter((episode) =>
      (episode.airDate === null || episode.airDate <= today) &&
      (item.seasonNumber === undefined
        ? !tracked?.ignoredSeasons?.includes(episode.seasonNumber)
        : episode.seasonNumber === item.seasonNumber),
    );
    const viewing = countMarathonViewing(episodes.map((episode) => ({
      runtimeMinutes: episode.runtimeMinutes,
      watched: watched.has(makeLocalEpisodeId({
        showTmdbId: item.tmdbId, seasonNumber: episode.seasonNumber, episodeNumber: episode.episodeNumber,
      })),
    })));
    const status = deriveEffectiveStatus({
      mediaType: 'show', status: item.seasonNumber === undefined ? storedStatus : TrackStatus.PLANNED,
      totalEpisodes: viewing.totalUnits, watchedEpisodes: viewing.watchedUnits,
    });
    return { ...item, viewing: { ...viewing, status } };
  });
}

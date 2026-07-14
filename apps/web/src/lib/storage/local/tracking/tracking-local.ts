/**
 * Local-first tracking read/write models. Implements every /tracking/* operation
 * the UI needs for a free (non-cloud) user, by merging the user's own marks
 * (tracking-local-store) with catalog aggregates fetched from the
 * server-proxied TMDB endpoints (catalog.api). The derivation rules match the
 * server exactly via the ported policies in tracking-policies.ts.
 *
 * Cost note: the cloud path answers each of these from one SQL query; the local
 * path has no database, so read models that span the whole library (library,
 * stats, upcoming) fetch one catalog aggregate per tracked show/movie. Catalog
 * responses are cached server-side, but this is inherently more chatty than the
 * cloud path — the accepted trade-off for keeping a free user's data on-device.
 */
import {
  DEFAULT_LIBRARY_PAGE,
  DEFAULT_LIBRARY_PAGE_SIZE,
  DEFAULT_LIBRARY_SORT,
  DEFAULT_LIBRARY_SORT_ORDER,
  DEFAULT_TRACKED_ITEM_STATUS,
  DEFAULT_UPCOMING_LIMIT,
  TrackStatus,
  type AddTrackedItem,
  type BulkMarkWatchedResponse,
  type EpisodeWatchResponse,
  type LibraryItem,
  type LibraryQuery,
  type LibraryResponse,
  type LibrarySort,
  type LibrarySortOrder,
  type MarkEpisodeWatchedBody,
  type NextEpisodeResponse,
  type ProgressResponse,
  type ShowAggregate,
  type ShowEpisodesViewResponse,
  type StatsResponse,
  type TrackedItemResponse,
  type UpcomingEpisode,
  type UpcomingEpisodesResponse,
} from '@arcatv/shared';

import { getMovie, getShow } from '../../../api/endpoints/catalog.api.js';
import { findLocalRating } from '../ratings-local-store.js';
import { makeLocalEpisodeId, parseLocalEpisodeId } from './episode-id.js';
import {
  assembleShowEpisodesView,
  calculateShowProgress,
  deriveEffectiveStatus,
  selectNextEpisode,
  type EpisodeCandidate,
  type ShowEpisodeRow,
  type ShowEpisodesViewEpisodeModel,
} from './tracking-policies.js';
import * as store from './tracking-local-store.js';
import type { AddTrackedItemInput } from '../../../api/endpoints/tracking.api.js';

// ---------------------------------------------------------------------------
// Catalog flattening
// ---------------------------------------------------------------------------

interface FlatEpisode {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  airDateStr: string | null;
  airDate: Date | null;
  runtimeMinutes: number | null;
}

function flattenShow(showTmdbId: number, aggregate: ShowAggregate): FlatEpisode[] {
  const episodes: FlatEpisode[] = [];
  for (const { season, episodes: seasonEpisodes } of aggregate.seasons) {
    for (const episode of seasonEpisodes) {
      episodes.push({
        id: makeLocalEpisodeId({ showTmdbId, seasonNumber: season.seasonNumber, episodeNumber: episode.episodeNumber }),
        seasonNumber: season.seasonNumber,
        episodeNumber: episode.episodeNumber,
        title: episode.title,
        airDateStr: episode.airDate,
        airDate: episode.airDate === null ? null : new Date(episode.airDate),
        runtimeMinutes: episode.runtimeMinutes,
      });
    }
  }
  return episodes;
}

function toEpisodeRow(episode: FlatEpisode): ShowEpisodeRow {
  return {
    id: episode.id,
    seasonNumber: episode.seasonNumber,
    episodeNumber: episode.episodeNumber,
    title: episode.title,
    airDate: episode.airDate,
  };
}

function toWireEpisode(episode: ShowEpisodesViewEpisodeModel, airDateStrById: Map<string, string | null>): {
  episodeId: string;
  episodeNumber: number;
  title: string | null;
  airDate: string | null;
  watched: boolean;
} {
  return {
    episodeId: episode.episodeId,
    episodeNumber: episode.episodeNumber,
    title: episode.title,
    airDate: airDateStrById.get(episode.episodeId) ?? null,
    watched: episode.watched,
  };
}

function assembleWireEpisodesView(
  episodes: FlatEpisode[],
  watchedIds: ReadonlySet<string>,
): ShowEpisodesViewResponse {
  const airDateStrById = new Map(episodes.map((episode) => [episode.id, episode.airDateStr]));
  const model = assembleShowEpisodesView(episodes.map(toEpisodeRow), watchedIds);
  return {
    seasons: model.seasons.map((season) => ({
      seasonNumber: season.seasonNumber,
      watchedCount: season.watchedCount,
      totalCount: season.totalCount,
      isComplete: season.isComplete,
      episodes: season.episodes.map((episode) => toWireEpisode(episode, airDateStrById)),
    })),
  };
}

function watchedIdsForShow(userId: string, episodes: FlatEpisode[]): ReadonlySet<string> {
  const all = store.watchedEpisodeIdSet(userId);
  return new Set(episodes.map((episode) => episode.id).filter((id) => all.has(id)));
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

function nowIso(): string {
  return new Date().toISOString();
}

function toTrackedItemResponse(item: store.LocalTrackedItem): TrackedItemResponse {
  return {
    id: item.id,
    mediaType: item.mediaType,
    tmdbId: item.tmdbId,
    status: item.status,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function addTrackedItem(userId: string, input: AddTrackedItemInput | AddTrackedItem): TrackedItemResponse {
  const status = input.status ?? DEFAULT_TRACKED_ITEM_STATUS;
  const item = store.addItem(userId, { mediaType: input.mediaType, tmdbId: input.tmdbId, status, now: nowIso() });
  return toTrackedItemResponse(item);
}

export function updateTrackedItemStatus(
  userId: string,
  trackedItemId: string,
  status: TrackStatus,
): TrackedItemResponse {
  const updated = store.updateItemStatus(userId, trackedItemId, status, nowIso());
  if (updated === null) throw new Error(`Tracked item not found: ${trackedItemId}`);
  return toTrackedItemResponse(updated);
}

export function markEpisodeWatched(
  userId: string,
  episodeId: string,
  body?: MarkEpisodeWatchedBody,
): EpisodeWatchResponse {
  const watchedAt = body?.watchedAt ?? nowIso();
  const record = store.markWatched(userId, episodeId, watchedAt);
  return { episodeId: record.episodeId, watchedAt: record.watchedAt };
}

export function unmarkEpisodeWatched(userId: string, episodeId: string): void {
  store.unmarkWatched(userId, episodeId);
}

function requireShowItem(userId: string, trackedItemId: string): store.LocalTrackedItem {
  const item = store.findItemById(userId, trackedItemId);
  if (item === null) throw new Error(`Tracked item not found: ${trackedItemId}`);
  return item;
}

export async function markSeasonWatched(
  userId: string,
  trackedItemId: string,
  seasonNumber: number,
): Promise<BulkMarkWatchedResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { markedCount: 0 };
  const episodes = flattenShow(item.tmdbId, await getShow(item.tmdbId));
  const ids = episodes.filter((episode) => episode.seasonNumber === seasonNumber).map((episode) => episode.id);
  return { markedCount: store.markManyWatched(userId, ids, nowIso()) };
}

export async function unmarkSeasonWatched(
  userId: string,
  trackedItemId: string,
  seasonNumber: number,
): Promise<BulkMarkWatchedResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { markedCount: 0 };
  const episodes = flattenShow(item.tmdbId, await getShow(item.tmdbId));
  const ids = episodes.filter((episode) => episode.seasonNumber === seasonNumber).map((episode) => episode.id);
  return { markedCount: store.deleteManyWatched(userId, ids) };
}

export async function markShowWatched(userId: string, trackedItemId: string): Promise<BulkMarkWatchedResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { markedCount: 0 };
  const episodes = flattenShow(item.tmdbId, await getShow(item.tmdbId));
  return { markedCount: store.markManyWatched(userId, episodes.map((episode) => episode.id), nowIso()) };
}

export async function unmarkShowWatched(userId: string, trackedItemId: string): Promise<BulkMarkWatchedResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { markedCount: 0 };
  const episodes = flattenShow(item.tmdbId, await getShow(item.tmdbId));
  return { markedCount: store.deleteManyWatched(userId, episodes.map((episode) => episode.id)) };
}

export function deleteTrackedItem(userId: string, trackedItemId: string): Promise<void> {
  store.deleteItem(userId, trackedItemId);
  return Promise.resolve();
}

// ---------------------------------------------------------------------------
// Per-item reads
// ---------------------------------------------------------------------------

export async function getProgress(userId: string, trackedItemId: string): Promise<ProgressResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') {
    return { mediaType: 'movie', status: item.status };
  }
  const episodes = flattenShow(item.tmdbId, await getShow(item.tmdbId));
  const watched = watchedIdsForShow(userId, episodes).size;
  const progress = calculateShowProgress({ watchedEpisodes: watched, totalEpisodes: episodes.length });
  return { mediaType: 'show', watchedEpisodes: progress.watchedEpisodes, totalEpisodes: progress.totalEpisodes, percent: progress.percent };
}

export async function getNextEpisode(userId: string, trackedItemId: string): Promise<NextEpisodeResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { episode: null };
  const episodes = flattenShow(item.tmdbId, await getShow(item.tmdbId));
  const candidates: EpisodeCandidate[] = episodes.map((episode) => ({
    id: episode.id,
    seasonNumber: episode.seasonNumber,
    episodeNumber: episode.episodeNumber,
    airDate: episode.airDate,
    title: episode.title,
  }));
  const next = selectNextEpisode({ episodes: candidates, watchedEpisodeIds: watchedIdsForShow(userId, episodes), now: new Date() });
  if (next === null) return { episode: null };
  const airDateStr = episodes.find((episode) => episode.id === next.id)?.airDateStr ?? null;
  return {
    episode: {
      episodeId: next.id,
      seasonNumber: next.seasonNumber,
      episodeNumber: next.episodeNumber,
      title: next.title ?? null,
      airDate: airDateStr,
    },
  };
}

export async function getShowEpisodesView(userId: string, trackedItemId: string): Promise<ShowEpisodesViewResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { seasons: [] };
  const episodes = flattenShow(item.tmdbId, await getShow(item.tmdbId));
  return assembleWireEpisodesView(episodes, watchedIdsForShow(userId, episodes));
}

export async function getShowEpisodesByTmdb(userId: string, tmdbId: number): Promise<ShowEpisodesViewResponse> {
  let aggregate: ShowAggregate;
  try {
    aggregate = await getShow(tmdbId);
  } catch {
    // Mirror the cloud "unknown show → empty, not 404" convention.
    return { seasons: [] };
  }
  const episodes = flattenShow(tmdbId, aggregate);
  return assembleWireEpisodesView(episodes, watchedIdsForShow(userId, episodes));
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

interface EnrichedLibraryItem {
  readonly wire: LibraryItem;
  readonly createdAt: string;
  readonly progressPercent: number | null;
}

async function enrichLibraryItem(userId: string, item: store.LocalTrackedItem): Promise<EnrichedLibraryItem> {
  const rating = findLocalRating(userId, item.mediaType, item.tmdbId)?.score ?? null;

  if (item.mediaType === 'movie') {
    const { movie } = await getMovie(item.tmdbId);
    const wire: LibraryItem = {
      trackedItemId: item.id,
      mediaType: 'movie',
      tmdbId: item.tmdbId,
      title: movie.title,
      posterPath: movie.posterPath,
      status: item.status,
      effectiveStatus: deriveEffectiveStatus({ status: item.status, mediaType: 'movie', watchedEpisodes: 0, totalEpisodes: 0 }),
      progress: { mediaType: 'movie', status: item.status },
      rating,
      updatedAt: item.updatedAt,
    };
    return { wire, createdAt: item.createdAt, progressPercent: null };
  }

  const aggregate = await getShow(item.tmdbId);
  const episodes = flattenShow(item.tmdbId, aggregate);
  const watchedEpisodes = watchedIdsForShow(userId, episodes).size;
  const totalEpisodes = episodes.length;
  const progress = calculateShowProgress({ watchedEpisodes, totalEpisodes });
  const wire: LibraryItem = {
    trackedItemId: item.id,
    mediaType: 'show',
    tmdbId: item.tmdbId,
    title: aggregate.show.title,
    posterPath: aggregate.show.posterPath,
    status: item.status,
    effectiveStatus: deriveEffectiveStatus({ status: item.status, mediaType: 'show', watchedEpisodes, totalEpisodes }),
    progress: { mediaType: 'show', watchedEpisodes: progress.watchedEpisodes, totalEpisodes: progress.totalEpisodes, percent: progress.percent },
    rating,
    updatedAt: item.updatedAt,
  };
  return { wire, createdAt: item.createdAt, progressPercent: progress.percent };
}

function matchesLibraryFilters(enriched: EnrichedLibraryItem, query: Partial<LibraryQuery>): boolean {
  const { wire } = enriched;
  if (query.search !== undefined && !wire.title.toLowerCase().includes(query.search.toLowerCase())) return false;
  if (query.mediaType !== undefined && wire.mediaType !== query.mediaType) return false;
  if (query.status !== undefined && wire.effectiveStatus !== query.status) return false;
  if (query.ratingMin !== undefined && (wire.rating === null || wire.rating < query.ratingMin)) return false;
  return true;
}

function directionFactor(order: LibrarySortOrder): number {
  return order === 'asc' ? 1 : -1;
}

/** Nulls always sort last regardless of order; non-null compared with the order factor. */
function compareNullableNumber(a: number | null, b: number | null, order: LibrarySortOrder): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * directionFactor(order);
}

function compareLibrary(a: EnrichedLibraryItem, b: EnrichedLibraryItem, sort: LibrarySort, order: LibrarySortOrder): number {
  const factor = directionFactor(order);
  let primary = 0;
  switch (sort) {
    case 'title':
      primary = a.wire.title.localeCompare(b.wire.title) * factor;
      break;
    case 'rating':
      primary = compareNullableNumber(a.wire.rating, b.wire.rating, order);
      break;
    case 'progress':
      primary = compareNullableNumber(a.progressPercent, b.progressPercent, order);
      break;
    case 'addedAt':
      primary = a.createdAt.localeCompare(b.createdAt) * factor;
      break;
    case 'updatedAt':
    default:
      primary = a.wire.updatedAt.localeCompare(b.wire.updatedAt) * factor;
      break;
  }
  if (primary !== 0) return primary;
  // Stable tiebreak: trackedItemId ascending (matches the SQL ORDER BY tail).
  return a.wire.trackedItemId.localeCompare(b.wire.trackedItemId);
}

export async function getLibrary(userId: string, query: Partial<LibraryQuery>): Promise<LibraryResponse> {
  const sort = query.sort ?? DEFAULT_LIBRARY_SORT;
  const order = query.order ?? DEFAULT_LIBRARY_SORT_ORDER;
  const page = query.page ?? DEFAULT_LIBRARY_PAGE;
  const pageSize = query.pageSize ?? DEFAULT_LIBRARY_PAGE_SIZE;

  const items = store.listItems(userId);
  const enriched = await Promise.all(items.map((item) => enrichLibraryItem(userId, item)));
  const filtered = enriched.filter((item) => matchesLibraryFilters(item, query));
  filtered.sort((a, b) => compareLibrary(a, b, sort, order));

  const totalItems = filtered.length;
  const totalPages = Math.ceil(totalItems / pageSize);
  const offset = (page - 1) * pageSize;
  const pageItems = filtered.slice(offset, offset + pageSize).map((item) => item.wire);

  return { page, pageSize, totalItems, totalPages, items: pageItems };
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

function groupWatchedIdsByShow(watchedIds: readonly string[]): Map<number, string[]> {
  const byShow = new Map<number, string[]>();
  for (const id of watchedIds) {
    const coords = parseLocalEpisodeId(id);
    if (coords === null) continue;
    const ids = byShow.get(coords.showTmdbId) ?? [];
    ids.push(id);
    byShow.set(coords.showTmdbId, ids);
  }
  return byShow;
}

export async function getStats(userId: string): Promise<StatsResponse> {
  const watchedIds = [...store.watchedEpisodeIdSet(userId)];
  const byShow = groupWatchedIdsByShow(watchedIds);

  let episodesRuntimeMinutes = 0;
  await Promise.all(
    [...byShow.entries()].map(async ([showTmdbId, ids]) => {
      const episodes = flattenShow(showTmdbId, await getShow(showTmdbId));
      const runtimeById = new Map(episodes.map((episode) => [episode.id, episode.runtimeMinutes ?? 0]));
      for (const id of ids) episodesRuntimeMinutes += runtimeById.get(id) ?? 0;
    }),
  );

  const completedMovies = store
    .listItems(userId)
    .filter((item) => item.mediaType === 'movie' && item.status === TrackStatus.COMPLETED);
  let moviesRuntimeMinutes = 0;
  await Promise.all(
    completedMovies.map(async (item) => {
      const { movie } = await getMovie(item.tmdbId);
      moviesRuntimeMinutes += movie.runtimeMinutes ?? 0;
    }),
  );

  return {
    watchedEpisodeCount: watchedIds.length,
    watchedShowCount: byShow.size,
    watchedMovieCount: completedMovies.length,
    episodesRuntimeMinutes,
    moviesRuntimeMinutes,
    totalRuntimeMinutes: episodesRuntimeMinutes + moviesRuntimeMinutes,
  };
}

// ---------------------------------------------------------------------------
// Upcoming calendar
// ---------------------------------------------------------------------------

function todayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function compareUpcoming(a: UpcomingEpisode, b: UpcomingEpisode): number {
  return (
    a.airDate.localeCompare(b.airDate) ||
    a.showTitle.localeCompare(b.showTitle) ||
    a.seasonNumber - b.seasonNumber ||
    a.episodeNumber - b.episodeNumber
  );
}

export async function getUpcoming(userId: string, limit: number = DEFAULT_UPCOMING_LIMIT): Promise<UpcomingEpisodesResponse> {
  const today = todayDateString();
  const shows = store
    .listItems(userId)
    .filter((item) => item.mediaType === 'show' && item.status !== TrackStatus.DROPPED);

  const perShow = await Promise.all(
    shows.map(async (item) => {
      const aggregate = await getShow(item.tmdbId);
      const episodes = flattenShow(item.tmdbId, aggregate);
      return episodes
        .filter((episode) => episode.airDateStr !== null && episode.airDateStr >= today)
        .map<UpcomingEpisode>((episode) => ({
          showTmdbId: item.tmdbId,
          showTitle: aggregate.show.title,
          posterPath: aggregate.show.posterPath,
          episodeId: episode.id,
          seasonNumber: episode.seasonNumber,
          episodeNumber: episode.episodeNumber,
          title: episode.title,
          airDate: episode.airDateStr as string,
        }));
    }),
  );

  const episodes = perShow.flat().sort(compareUpcoming).slice(0, limit);
  return { episodes };
}

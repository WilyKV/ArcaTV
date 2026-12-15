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
  type MovieSummary,
  type NextEpisodeResponse,
  type ProgressResponse,
  type ShowAggregate,
  type ShowEpisodesViewResponse,
  type ShowSummary,
  type StatsResponse,
  type TrackedItemResponse,
  type UpcomingEpisode,
  type UpcomingEpisodesResponse,
} from '@arcatv/shared';

import { getCatalogSummary, getShow } from '../../../api/endpoints/catalog.api.js';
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

/**
 * The batch-summary counterpart of flattenShow: the lean `ShowSummary` from
 * `POST /catalog/summary` already carries a flat episode list, so this just
 * re-hydrates the deterministic composite id + a Date per episode. Used by the
 * whole-library read models (library/stats/upcoming), which fetch every
 * tracked show's summary in ONE request instead of one getShow per item
 * (audit infra-cost #1).
 */
function flattenShowSummary(showTmdbId: number, summary: ShowSummary): FlatEpisode[] {
  return summary.episodes.map((episode) => ({
    id: makeLocalEpisodeId({ showTmdbId, seasonNumber: episode.seasonNumber, episodeNumber: episode.episodeNumber }),
    seasonNumber: episode.seasonNumber,
    episodeNumber: episode.episodeNumber,
    title: episode.title,
    airDateStr: episode.airDate,
    airDate: episode.airDate === null ? null : new Date(episode.airDate),
    runtimeMinutes: episode.runtimeMinutes,
  }));
}

interface SummaryMaps {
  readonly showsById: Map<number, ShowSummary>;
  readonly moviesById: Map<number, MovieSummary>;
}

/**
 * One batched catalog read for a whole set of tracked items. Replaces the
 * per-item getShow/getMovie fan-out that used to blow the catalog throttle
 * after a large import (audit infra-cost #1). Empty id lists are still sent;
 * the server short-circuits them. Ids the server cache doesn't know are simply
 * absent from the maps — callers treat a missing entry as "skip this item"
 * rather than failing the whole view (audit correctness #7).
 */
async function fetchSummaries(showTmdbIds: readonly number[], movieTmdbIds: readonly number[]): Promise<SummaryMaps> {
  const { shows, movies } = await getCatalogSummary(showTmdbIds, movieTmdbIds);
  return {
    showsById: new Map(shows.map((summary) => [summary.tmdbId, summary])),
    moviesById: new Map(movies.map((summary) => [summary.tmdbId, summary])),
  };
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

export { setSeasonIgnored } from './tracking-local-store.js';

function includedEpisodes(item: store.LocalTrackedItem, episodes: FlatEpisode[]): FlatEpisode[] {
  return episodes.filter((episode) => !item.ignoredSeasons?.includes(episode.seasonNumber));
}

export async function markShowWatched(userId: string, trackedItemId: string): Promise<BulkMarkWatchedResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { markedCount: 0 };
  const episodes = includedEpisodes(item, flattenShow(item.tmdbId, await getShow(item.tmdbId)));
  return { markedCount: store.markManyWatched(userId, episodes.map((episode) => episode.id), nowIso()) };
}

export async function unmarkShowWatched(userId: string, trackedItemId: string): Promise<BulkMarkWatchedResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { markedCount: 0 };
  const episodes = includedEpisodes(item, flattenShow(item.tmdbId, await getShow(item.tmdbId)));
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
  const episodes = includedEpisodes(item, flattenShow(item.tmdbId, await getShow(item.tmdbId)));
  const watched = watchedIdsForShow(userId, episodes).size;
  const progress = calculateShowProgress({ watchedEpisodes: watched, totalEpisodes: episodes.length });
  return {
    mediaType: 'show',
    ...(item.ignoredSeasons?.length ? { ignoredSeasons: item.ignoredSeasons } : {}),
    ...progress,
  };
}

export async function getNextEpisode(userId: string, trackedItemId: string): Promise<NextEpisodeResponse> {
  const item = requireShowItem(userId, trackedItemId);
  if (item.mediaType === 'movie') return { episode: null };
  const episodes = includedEpisodes(item, flattenShow(item.tmdbId, await getShow(item.tmdbId)));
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

/**
 * Enriches a tracked item into a wire `LibraryItem` from pre-fetched batch
 * summaries — no network. Returns `null` when the item's summary is absent from
 * the maps (uncached tmdbId): the caller drops it from the page rather than
 * failing the whole library, so one unresolvable item can't break every other
 * one (audit correctness #7).
 */
function enrichLibraryItem(userId: string, item: store.LocalTrackedItem, summaries: SummaryMaps): EnrichedLibraryItem | null {
  const rating = findLocalRating(userId, item.mediaType, item.tmdbId)?.score ?? null;

  if (item.mediaType === 'movie') {
    const movie = summaries.moviesById.get(item.tmdbId);
    if (movie === undefined) return null;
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

  const summary = summaries.showsById.get(item.tmdbId);
  if (summary === undefined) return null;
  const episodes = includedEpisodes(item, flattenShowSummary(item.tmdbId, summary));
  const watchedEpisodes = watchedIdsForShow(userId, episodes).size;
  const totalEpisodes = episodes.length;
  const progress = calculateShowProgress({ watchedEpisodes, totalEpisodes });
  const wire: LibraryItem = {
    trackedItemId: item.id,
    mediaType: 'show',
    tmdbId: item.tmdbId,
    title: summary.title,
    posterPath: summary.posterPath,
    status: item.status,
    effectiveStatus: deriveEffectiveStatus({ status: item.status, mediaType: 'show', watchedEpisodes, totalEpisodes }),
    progress: { mediaType: 'show', watchedEpisodes: progress.watchedEpisodes, totalEpisodes: progress.totalEpisodes, percent: progress.percent },
    rating,
    updatedAt: item.updatedAt,
  };
  return { wire, createdAt: item.createdAt, progressPercent: progress.percent };
}

function partitionTmdbIds(items: readonly store.LocalTrackedItem[]): { showTmdbIds: number[]; movieTmdbIds: number[] } {
  const showTmdbIds: number[] = [];
  const movieTmdbIds: number[] = [];
  for (const item of items) {
    if (item.mediaType === 'movie') movieTmdbIds.push(item.tmdbId);
    else showTmdbIds.push(item.tmdbId);
  }
  return { showTmdbIds, movieTmdbIds };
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
  const { showTmdbIds, movieTmdbIds } = partitionTmdbIds(items);
  const summaries = await fetchSummaries(showTmdbIds, movieTmdbIds);
  const enriched = items
    .map((item) => enrichLibraryItem(userId, item, summaries))
    .filter((item): item is EnrichedLibraryItem => item !== null);
  const filtered = enriched.filter((item) => matchesLibraryFilters(item, query));
  filtered.sort((a, b) => compareLibrary(a, b, sort, order));

  const totalItems = filtered.length;
  const totalPages = Math.ceil(totalItems / pageSize);
  const offset = (page - 1) * pageSize;
  const pageItems = filtered.slice(offset, offset + pageSize).map((item) => item.wire);

  return { page, pageSize, totalItems, totalPages, items: pageItems };
}

/**
 * Resolves a single tracked item by (mediaType, tmdbId) for the fiche pages,
 * in O(1) local lookups + ONE catalog summary request — no library pagination
 * (audit infra-cost #2). Matching on BOTH mediaType and tmdbId is what keeps a
 * movie and a show that happen to share the same numeric TMDB id from resolving
 * to each other (audit correctness #3): the movie and TV id spaces overlap.
 */
export async function getTrackedItemByTmdb(
  userId: string,
  tmdbId: number,
  mediaType: 'show' | 'movie',
): Promise<LibraryItem | null> {
  const item = store.findItemByTmdb(userId, mediaType, tmdbId);
  if (item === null) return null;
  const { showTmdbIds, movieTmdbIds } = partitionTmdbIds([item]);
  const summaries = await fetchSummaries(showTmdbIds, movieTmdbIds);
  return enrichLibraryItem(userId, item, summaries)?.wire ?? null;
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

  const completedMovies = store
    .listItems(userId)
    .filter((item) => item.mediaType === 'movie' && item.status === TrackStatus.COMPLETED);

  // One batched read for every show with watches + every completed movie,
  // instead of one getShow/getMovie per item (audit infra-cost #1).
  const { showsById, moviesById } = await fetchSummaries(
    [...byShow.keys()],
    completedMovies.map((item) => item.tmdbId),
  );

  let episodesRuntimeMinutes = 0;
  for (const [showTmdbId, ids] of byShow) {
    const summary = showsById.get(showTmdbId);
    if (summary === undefined) continue;
    const episodes = flattenShowSummary(showTmdbId, summary);
    const runtimeById = new Map(episodes.map((episode) => [episode.id, episode.runtimeMinutes ?? 0]));
    for (const id of ids) episodesRuntimeMinutes += runtimeById.get(id) ?? 0;
  }

  let moviesRuntimeMinutes = 0;
  for (const item of completedMovies) {
    const movie = moviesById.get(item.tmdbId);
    if (movie !== undefined) moviesRuntimeMinutes += movie.runtimeMinutes ?? 0;
  }

  return {
    watchedEpisodeCount: watchedIds.length,
    watchedShowCount: byShow.size,
    watchedMovieCount: completedMovies.length,
    episodesRuntimeMinutes,
    moviesRuntimeMinutes,
    totalRuntimeMinutes: episodesRuntimeMinutes + moviesRuntimeMinutes,
  };
}

/**
 * Every episode watch as a { watchedAt, minutes } point, for the enriched Stats
 * page's time-series and marathons. Runtime is resolved from one batched
 * catalog read (audit infra-cost #1). Local-first only: cloud has no
 * list-all-watches endpoint, so the facade returns null there.
 */
export async function getWatchPoints(userId: string): Promise<Array<{ watchedAt: string; minutes: number }>> {
  const watches = store.listWatches(userId);
  if (watches.length === 0) return [];
  const byShow = groupWatchedIdsByShow(watches.map((watch) => watch.episodeId));
  const { showsById } = await fetchSummaries([...byShow.keys()], []);

  const runtimeById = new Map<string, number>();
  for (const [showTmdbId, summary] of showsById) {
    for (const episode of flattenShowSummary(showTmdbId, summary)) {
      runtimeById.set(episode.id, episode.runtimeMinutes ?? 0);
    }
  }

  return watches.map((watch) => ({ watchedAt: watch.watchedAt, minutes: runtimeById.get(watch.episodeId) ?? 0 }));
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

  // One batched read for every non-dropped tracked show (audit infra-cost #1).
  const { showsById } = await fetchSummaries(
    shows.map((item) => item.tmdbId),
    [],
  );

  const perShow = shows.map((item) => {
    const summary = showsById.get(item.tmdbId);
    if (summary === undefined) return [];
    const episodes = includedEpisodes(item, flattenShowSummary(item.tmdbId, summary));
    return episodes
      .filter((episode) => episode.airDateStr !== null && episode.airDateStr >= today)
      .map<UpcomingEpisode>((episode) => ({
        showTmdbId: item.tmdbId,
        showTitle: summary.title,
        posterPath: summary.posterPath,
        episodeId: episode.id,
        seasonNumber: episode.seasonNumber,
        episodeNumber: episode.episodeNumber,
        title: episode.title,
        airDate: episode.airDateStr as string,
      }));
  });

  const episodes = perShow.flat().sort(compareUpcoming).slice(0, limit);
  return { episodes };
}

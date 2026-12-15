/**
 * Tracking storage facade — the Strategy switch between the cloud tracking API
 * and the local-first implementation, mirroring favorites.storage. Every domain
 * hook imports the operations from here instead of tracking.api directly, so the
 * tracking UI behaves identically whether the signed-in user is cloud-backed
 * (admin/subscriber) or local-first (free).
 *
 * The active strategy is read from storageModeStore (set by AuthContext from
 * the server-derived me.cloudEnabled). tracking.api stays a pure cloud client;
 * this facade only routes and, on the local path, supplies the current userId.
 */
import type {
  BulkMarkWatchedResponse,
  EpisodeWatchResponse,
  LibraryItem,
  LibraryQuery,
  LibraryResponse,
  MarkEpisodeWatchedBody,
  NextEpisodeResponse,
  ProgressResponse,
  ShowEpisodesViewResponse,
  StatsResponse,
  TodayProgress,
  TrackStatus,
  TrackedItemResponse,
  UpcomingEpisodesResponse,
} from '@arcatv/shared';

import { storageModeStore } from '../../storage/storage-mode.js';
import * as local from '../../storage/local/tracking/tracking-local.js';
import * as cloud from './tracking.api.js';
import type { AddTrackedItemInput } from './tracking.api.js';

export type { AddTrackedItemInput } from './tracking.api.js';

const ANONYMOUS_USER_ID = 'anonymous';

function isLocal(): boolean {
  return storageModeStore.get().mode === 'local';
}

function currentUserId(): string {
  return storageModeStore.get().userId ?? ANONYMOUS_USER_ID;
}

export function getLibrary(query: Partial<LibraryQuery>): Promise<LibraryResponse> {
  return isLocal() ? local.getLibrary(currentUserId(), query) : cloud.getLibrary(query);
}

const BY_TMDB_LOOKUP_PAGE_SIZE = 100;

/**
 * Cloud fallback for getTrackedItemByTmdb: no dedicated by-tmdb endpoint yet,
 * so page the library (server-side filtered by mediaType to halve the scan) and
 * match on BOTH mediaType and tmdbId. Page 1 first (covers the common
 * small-library case in one request); remaining pages only if needed. Cloud is
 * admin/subscriber-only and each page is a single indexed SQL query, so this is
 * acceptable until a `GET /tracking/by-tmdb` endpoint lands.
 */
async function findCloudTrackedItemByTmdb(tmdbId: number, mediaType: 'show' | 'movie'): Promise<LibraryItem | null> {
  const query: Partial<LibraryQuery> = { page: 1, pageSize: BY_TMDB_LOOKUP_PAGE_SIZE, mediaType };
  const first = await cloud.getLibrary(query);
  const onFirstPage = first.items.find((item) => item.tmdbId === tmdbId && item.mediaType === mediaType);
  if (onFirstPage !== undefined || first.totalPages <= 1) {
    return onFirstPage ?? null;
  }

  const remainingPages = await Promise.all(
    Array.from({ length: first.totalPages - 1 }, (_unused, index) =>
      cloud.getLibrary({ ...query, page: index + 2 }),
    ),
  );
  for (const page of remainingPages) {
    const found = page.items.find((item) => item.tmdbId === tmdbId && item.mediaType === mediaType);
    if (found !== undefined) return found;
  }
  return null;
}

/**
 * Resolves a single tracked item by (mediaType, tmdbId) for the fiche pages.
 * Local: O(1) store read + one catalog summary request (audit infra-cost #2).
 * Cloud: paginated fallback. Both match on mediaType too, so a movie and a show
 * sharing a numeric TMDB id never resolve to each other (audit correctness #3).
 */
export function getTrackedItemByTmdb(tmdbId: number, mediaType: 'show' | 'movie'): Promise<LibraryItem | null> {
  return isLocal()
    ? local.getTrackedItemByTmdb(currentUserId(), tmdbId, mediaType)
    : findCloudTrackedItemByTmdb(tmdbId, mediaType);
}

export function addTrackedItem(input: AddTrackedItemInput): Promise<TrackedItemResponse> {
  return isLocal() ? Promise.resolve(local.addTrackedItem(currentUserId(), input)) : cloud.addTrackedItem(input);
}

export function getProgress(trackedItemId: string): Promise<ProgressResponse> {
  return isLocal() ? local.getProgress(currentUserId(), trackedItemId) : cloud.getProgress(trackedItemId);
}

export function getNextEpisode(trackedItemId: string): Promise<NextEpisodeResponse> {
  return isLocal() ? local.getNextEpisode(currentUserId(), trackedItemId) : cloud.getNextEpisode(trackedItemId);
}

export function markEpisodeWatched(episodeId: string, body?: MarkEpisodeWatchedBody): Promise<EpisodeWatchResponse> {
  return isLocal()
    ? Promise.resolve(local.markEpisodeWatched(currentUserId(), episodeId, body))
    : cloud.markEpisodeWatched(episodeId, body);
}

export function getShowEpisodesView(trackedItemId: string): Promise<ShowEpisodesViewResponse> {
  return isLocal() ? local.getShowEpisodesView(currentUserId(), trackedItemId) : cloud.getShowEpisodesView(trackedItemId);
}

export function getShowEpisodesByTmdb(tmdbId: number): Promise<ShowEpisodesViewResponse> {
  return isLocal() ? local.getShowEpisodesByTmdb(currentUserId(), tmdbId) : cloud.getShowEpisodesByTmdb(tmdbId);
}

export function unmarkEpisodeWatched(episodeId: string): Promise<void> {
  return isLocal()
    ? Promise.resolve(local.unmarkEpisodeWatched(currentUserId(), episodeId))
    : cloud.unmarkEpisodeWatched(episodeId);
}

export function markSeasonWatched(trackedItemId: string, seasonNumber: number): Promise<BulkMarkWatchedResponse> {
  return isLocal()
    ? local.markSeasonWatched(currentUserId(), trackedItemId, seasonNumber)
    : cloud.markSeasonWatched(trackedItemId, seasonNumber);
}

export function unmarkSeasonWatched(trackedItemId: string, seasonNumber: number): Promise<BulkMarkWatchedResponse> {
  return isLocal()
    ? local.unmarkSeasonWatched(currentUserId(), trackedItemId, seasonNumber)
    : cloud.unmarkSeasonWatched(trackedItemId, seasonNumber);
}

export function markShowWatched(trackedItemId: string): Promise<BulkMarkWatchedResponse> {
  return isLocal() ? local.markShowWatched(currentUserId(), trackedItemId) : cloud.markShowWatched(trackedItemId);
}

export function unmarkShowWatched(trackedItemId: string): Promise<BulkMarkWatchedResponse> {
  return isLocal() ? local.unmarkShowWatched(currentUserId(), trackedItemId) : cloud.unmarkShowWatched(trackedItemId);
}

export function deleteTrackedItem(trackedItemId: string): Promise<void> {
  return isLocal() ? local.deleteTrackedItem(currentUserId(), trackedItemId) : cloud.deleteTrackedItem(trackedItemId);
}

export function updateTrackedItemStatus(trackedItemId: string, status: TrackStatus): Promise<TrackedItemResponse> {
  return isLocal()
    ? Promise.resolve(local.updateTrackedItemStatus(currentUserId(), trackedItemId, status))
    : cloud.updateTrackedItemStatus(trackedItemId, status);
}

export function getStats(): Promise<StatsResponse> {
  return isLocal() ? local.getStats(currentUserId()) : cloud.getStats();
}

export function getUpcoming(limit?: number): Promise<UpcomingEpisodesResponse> {
  return isLocal() ? local.getUpcoming(currentUserId(), limit) : cloud.getUpcoming(limit);
}

/**
 * Raw per-watch points ({ watchedAt, minutes }) for the enriched Stats page.
 * Local-first only — cloud has no list-all-watches endpoint yet, so this
 * returns null there and the UI simply omits the detailed charts.
 */
export function getWatchPoints(): Promise<Array<{ watchedAt: string; minutes: number }> | null> {
  return isLocal() ? local.getWatchPoints(currentUserId()) : Promise.resolve(null);
}

/** `YYYY-MM-DD` for a Date in local time (matches the user's "today"). */
function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Midnight at the start of the caller's local day, as an ISO instant. */
function startOfLocalDayIso(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).toISOString();
}

/**
 * Today's watch activity (episodes + minutes since local midnight) for the
 * daily-challenges progress, in BOTH storage modes:
 *   - local: derived from the on-device watch points (real timestamps),
 *   - cloud: a single `GET /tracking/today-activity` scoped server-side.
 * `moviesToday` is always 0 today (no movie-based challenge in the pool).
 */
export async function getTodayActivity(): Promise<TodayProgress> {
  if (isLocal()) {
    const points = await local.getWatchPoints(currentUserId());
    const todayKey = localDateKey(new Date());
    let episodesToday = 0;
    let minutesToday = 0;
    for (const point of points) {
      const when = new Date(point.watchedAt);
      if (Number.isNaN(when.getTime())) continue;
      if (localDateKey(when) === todayKey) {
        episodesToday += 1;
        minutesToday += Math.max(0, point.minutes);
      }
    }
    return { episodesToday, minutesToday, moviesToday: 0 };
  }
  const activity = await cloud.getTodayActivity(startOfLocalDayIso());
  return { episodesToday: activity.episodesToday, minutesToday: activity.minutesToday, moviesToday: 0 };
}

export async function setSeasonIgnored(id: string, season: number, ignored: boolean): Promise<void> {
  if (isLocal()) local.setSeasonIgnored(currentUserId(), id, season, ignored);
  else await cloud.setSeasonIgnored(id, season, ignored);
}

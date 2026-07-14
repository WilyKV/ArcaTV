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
  LibraryQuery,
  LibraryResponse,
  MarkEpisodeWatchedBody,
  NextEpisodeResponse,
  ProgressResponse,
  ShowEpisodesViewResponse,
  StatsResponse,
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

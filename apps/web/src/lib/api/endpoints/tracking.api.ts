import {
  trackedItemResponseSchema,
  libraryResponseSchema,
  progressResponseSchema,
  nextEpisodeResponseSchema,
  episodeWatchResponseSchema,
  bulkMarkWatchedResponseSchema,
  showEpisodesViewResponseSchema,
  statsResponseSchema,
  todayActivityResponseSchema,
  upcomingEpisodesResponseSchema,
  type LibraryQuery,
  type LibraryResponse,
  type TrackedItemResponse,
  type TrackStatus,
  type ProgressResponse,
  type NextEpisodeResponse,
  type MarkEpisodeWatchedBody,
  type EpisodeWatchResponse,
  type BulkMarkWatchedResponse,
  type ShowEpisodesViewResponse,
  type StatsResponse,
  type TodayActivityResponse,
  type UpcomingEpisodesResponse,
} from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

/**
 * Input accepted by `addTrackedItem`. Deliberately narrower than the shared
 * `AddTrackedItem` type (`z.infer<typeof addTrackedItemSchema>`): Zod's
 * `.optional().default(...)` makes `status` a *required* key on the inferred
 * TS type (its output is never `undefined`), even though callers may omit it
 * and let the server apply `PLANNED`. The "Add to my library" button never
 * offers a status choice, so it only ever supplies `{ tmdbId, mediaType }` —
 * this local type keeps `status` genuinely optional for that call site while
 * still accepting a full `AddTrackedItem` (a required key satisfies an
 * optional one).
 */
export interface AddTrackedItemInput {
  readonly tmdbId: number;
  readonly mediaType: 'show' | 'movie';
  readonly status?: TrackStatus;
}

function buildLibraryQuery(query: Partial<LibraryQuery>): Record<string, string | number | undefined> {
  const params: Record<string, string | number | undefined> = {};
  if (query.search !== undefined) params['search'] = query.search;
  if (query.mediaType !== undefined) params['mediaType'] = query.mediaType;
  if (query.status !== undefined) params['status'] = query.status;
  if (query.ratingMin !== undefined) params['ratingMin'] = query.ratingMin;
  if (query.sort !== undefined) params['sort'] = query.sort;
  if (query.order !== undefined) params['order'] = query.order;
  if (query.page !== undefined) params['page'] = query.page;
  if (query.pageSize !== undefined) params['pageSize'] = query.pageSize;
  return params;
}

export async function getLibrary(query: Partial<LibraryQuery>): Promise<LibraryResponse> {
  return apiRequestParsed(libraryResponseSchema, '/tracking/library', {
    auth: true,
    query: buildLibraryQuery(query),
  });
}

function buildAddTrackedItemBody(input: AddTrackedItemInput): Record<string, unknown> {
  const body: Record<string, unknown> = { tmdbId: input.tmdbId, mediaType: input.mediaType };
  if (input.status !== undefined) {
    body['status'] = input.status;
  }
  return body;
}

export async function addTrackedItem(input: AddTrackedItemInput): Promise<TrackedItemResponse> {
  return apiRequestParsed(trackedItemResponseSchema, '/tracking/items', {
    auth: true,
    method: 'POST',
    body: buildAddTrackedItemBody(input),
  });
}

export async function getProgress(trackedItemId: string): Promise<ProgressResponse> {
  return apiRequestParsed(progressResponseSchema, `/tracking/items/${trackedItemId}/progress`, {
    auth: true,
  });
}

export async function getNextEpisode(trackedItemId: string): Promise<NextEpisodeResponse> {
  return apiRequestParsed(nextEpisodeResponseSchema, `/tracking/items/${trackedItemId}/next-episode`, {
    auth: true,
  });
}

export async function markEpisodeWatched(
  episodeId: string,
  body?: MarkEpisodeWatchedBody,
): Promise<EpisodeWatchResponse> {
  return apiRequestParsed(episodeWatchResponseSchema, `/tracking/episodes/${episodeId}/watched`, {
    auth: true,
    method: 'POST',
    body: body ?? {},
  });
}

export async function getShowEpisodesView(trackedItemId: string): Promise<ShowEpisodesViewResponse> {
  return apiRequestParsed(showEpisodesViewResponseSchema, `/tracking/items/${trackedItemId}/episodes`, {
    auth: true,
  });
}

export async function getShowEpisodesByTmdb(tmdbId: number): Promise<ShowEpisodesViewResponse> {
  return apiRequestParsed(showEpisodesViewResponseSchema, `/tracking/shows/${tmdbId}/episodes`, {
    auth: true,
  });
}

export async function unmarkEpisodeWatched(episodeId: string): Promise<void> {
  await apiRequest(`/tracking/episodes/${episodeId}/watched`, { auth: true, method: 'DELETE' });
}

export async function markSeasonWatched(
  trackedItemId: string,
  seasonNumber: number,
): Promise<BulkMarkWatchedResponse> {
  return apiRequestParsed(
    bulkMarkWatchedResponseSchema,
    `/tracking/items/${trackedItemId}/seasons/${seasonNumber}/watched`,
    { auth: true, method: 'POST' },
  );
}

export async function updateTrackedItemStatus(
  trackedItemId: string,
  status: TrackStatus,
): Promise<TrackedItemResponse> {
  return apiRequestParsed(trackedItemResponseSchema, `/tracking/items/${trackedItemId}/status`, {
    auth: true,
    method: 'PATCH',
    body: { status },
  });
}

export async function markShowWatched(trackedItemId: string): Promise<BulkMarkWatchedResponse> {
  return apiRequestParsed(bulkMarkWatchedResponseSchema, `/tracking/items/${trackedItemId}/watched`, {
    auth: true,
    method: 'POST',
  });
}

export async function unmarkShowWatched(trackedItemId: string): Promise<BulkMarkWatchedResponse> {
  return apiRequestParsed(bulkMarkWatchedResponseSchema, `/tracking/items/${trackedItemId}/watched`, {
    auth: true,
    method: 'DELETE',
  });
}

export async function deleteTrackedItem(trackedItemId: string): Promise<void> {
  await apiRequest(`/tracking/items/${trackedItemId}`, { auth: true, method: 'DELETE' });
}

export async function unmarkSeasonWatched(
  trackedItemId: string,
  seasonNumber: number,
): Promise<BulkMarkWatchedResponse> {
  return apiRequestParsed(
    bulkMarkWatchedResponseSchema,
    `/tracking/items/${trackedItemId}/seasons/${seasonNumber}/watched`,
    { auth: true, method: 'DELETE' },
  );
}

export async function getStats(): Promise<StatsResponse> {
  return apiRequestParsed(statsResponseSchema, '/tracking/stats', { auth: true });
}

/**
 * The caller's episode-watch activity since `sinceIso` (the start of their
 * local day), used to evaluate daily-challenge progress for cloud-backed users.
 */
export async function getTodayActivity(sinceIso: string): Promise<TodayActivityResponse> {
  return apiRequestParsed(todayActivityResponseSchema, '/tracking/today-activity', {
    auth: true,
    query: { since: sinceIso },
  });
}

export async function getUpcoming(limit?: number): Promise<UpcomingEpisodesResponse> {
  return apiRequestParsed(upcomingEpisodesResponseSchema, '/tracking/upcoming', {
    auth: true,
    ...(limit !== undefined ? { query: { limit } } : {}),
  });
}

export async function setSeasonIgnored(id: string, season: number, ignored: boolean): Promise<void> {
  await apiRequest(`/tracking/items/${id}/seasons/${season}/ignored`, {
    auth: true, method: ignored ? 'POST' : 'DELETE',
  });
}

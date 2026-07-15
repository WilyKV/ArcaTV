import { listRatingsResponseSchema, ratingResponseSchema, type RatingResponse } from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

/**
 * Input accepted by `upsertRating`, restricted to the show/movie targets
 * this tranche covers (season/episode are out of scope for T6b — see
 * @arcatv/shared's `upsertRatingSchema` for the full discriminated union).
 * `comment` is genuinely optional here (never present as `undefined`),
 * matching `exactOptionalPropertyTypes`.
 */
export interface UpsertRatingInput {
  readonly targetType: 'show' | 'movie';
  readonly tmdbId: number;
  readonly score: number;
  readonly comment?: string;
}

export interface RatingTargetInput {
  readonly targetType: 'show' | 'movie';
  readonly tmdbId: number;
}

/**
 * GET /ratings/by-target. Deliberately does NOT swallow a 404
 * RATING_NOT_FOUND — the server returns that status when the caller has
 * never rated the target (never a bare 200-null body), and turning it into
 * a `null` success state is the consuming hook's job, not this thin
 * wrapper's (see features/ratings/hooks/use-rating.ts).
 */
export async function getRatingByTarget(target: RatingTargetInput): Promise<RatingResponse> {
  return apiRequestParsed(ratingResponseSchema, '/ratings/by-target', {
    auth: true,
    query: { targetType: target.targetType, tmdbId: target.tmdbId },
  });
}

function buildUpsertRatingBody(input: UpsertRatingInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    targetType: input.targetType,
    tmdbId: input.tmdbId,
    score: input.score,
  };
  if (input.comment !== undefined) {
    body['comment'] = input.comment;
  }
  return body;
}

export async function upsertRating(input: UpsertRatingInput): Promise<RatingResponse> {
  return apiRequestParsed(ratingResponseSchema, '/ratings', {
    auth: true,
    method: 'POST',
    body: buildUpsertRatingBody(input),
  });
}

/**
 * Total number of ratings the caller has, from the cloud list endpoint's
 * `totalItems` (fetches a single-item page — we only need the count). Feeds
 * gamification XP/badges for cloud accounts.
 */
export async function fetchRatingsCount(): Promise<number> {
  const page = await apiRequestParsed(listRatingsResponseSchema, '/ratings', {
    auth: true,
    query: { page: 1, pageSize: 1 },
  });
  return page.totalItems;
}

export async function deleteRating(ratingId: string): Promise<void> {
  await apiRequest(`/ratings/${ratingId}`, { auth: true, method: 'DELETE' });
}

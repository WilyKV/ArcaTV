/**
 * Local-first ratings strategy — the `'local'` counterpart of ratings.api. For
 * a free (non-cloud) user, personal 1-10 scores live in localStorage,
 * namespaced per userId. Scope matches the web ratings UI (T6b): show/movie
 * targets only (season/episode ratings are not surfaced client-side).
 *
 * One rating per (targetType, tmdbId), mirroring the server's UPSERT semantics
 * (ADR-0010): re-rating the same target updates it in place. "Not rated" is a
 * 404 RATING_NOT_FOUND — an ApiError, so the consuming hook's existing
 * catch-404-as-null logic works identically on the local path.
 */
import type { RatingResponse } from '@arcatv/shared';

import { ApiError } from '../../api/errors.js';
import type { RatingTargetInput, UpsertRatingInput } from '../../api/endpoints/ratings.api.js';

const STORAGE_PREFIX = 'arcatv:ratings:';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

function readAll(userId: string): RatingResponse[] {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RatingResponse[]) : [];
  } catch {
    return [];
  }
}

function writeAll(userId: string, ratings: RatingResponse[]): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(ratings));
}

function matchesTarget(rating: RatingResponse, targetType: 'show' | 'movie', tmdbId: number): boolean {
  return (
    (rating.target.targetType === 'show' || rating.target.targetType === 'movie') &&
    rating.target.targetType === targetType &&
    rating.target.tmdbId === tmdbId
  );
}

function notRatedError(): ApiError {
  return new ApiError({ type: 'about:blank', title: 'Not Found', status: 404, code: 'RATING_NOT_FOUND' });
}

/** Returns the caller's rating for (targetType, tmdbId), or null when unrated — no throw. */
export function findLocalRating(userId: string, targetType: 'show' | 'movie', tmdbId: number): RatingResponse | null {
  return readAll(userId).find((rating) => matchesTarget(rating, targetType, tmdbId)) ?? null;
}

export function getLocalRatingByTarget(userId: string, target: RatingTargetInput): Promise<RatingResponse> {
  const found = findLocalRating(userId, target.targetType, target.tmdbId);
  if (found === null) return Promise.reject(notRatedError());
  return Promise.resolve(found);
}

export function upsertLocalRating(userId: string, input: UpsertRatingInput): Promise<RatingResponse> {
  const ratings = readAll(userId);
  const now = new Date().toISOString();
  const existing = ratings.find((rating) => matchesTarget(rating, input.targetType, input.tmdbId));

  const rating: RatingResponse = {
    id: existing?.id ?? crypto.randomUUID(),
    target: { targetType: input.targetType, tmdbId: input.tmdbId },
    score: input.score,
    comment: input.comment ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const next = existing === undefined ? [...ratings, rating] : ratings.map((r) => (r.id === existing.id ? rating : r));
  writeAll(userId, next);
  return Promise.resolve(rating);
}

export function deleteLocalRating(userId: string, ratingId: string): Promise<void> {
  writeAll(userId, readAll(userId).filter((rating) => rating.id !== ratingId));
  return Promise.resolve();
}

/** How many ratings the local user has given — feeds gamification XP/badges. */
export function countLocalRatings(userId: string): number {
  return readAll(userId).length;
}

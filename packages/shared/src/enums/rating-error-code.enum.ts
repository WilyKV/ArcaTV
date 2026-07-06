import { z } from 'zod';

/**
 * Stable, machine-readable error codes for the `ratings` module (a user's
 * personal 1-10 score + optional comment on a show/season/episode/movie),
 * surfaced as the `code` field of the RFC 7807 problem+json body (see
 * ../errors/problem-details.ts). Mirrors `TrackingErrorCode`'s /
 * `FavoritesErrorCode`'s / `ListsErrorCode`'s shape: apps/web branches on a
 * specific failure instead of parsing human-readable `detail` strings, and
 * apps/api's tests/use-cases share this single source of truth.
 *
 * Anti-enumeration note (OWASP A01, ADR-0009 "isolation stricte"): every
 * `*_NOT_FOUND` code below is returned with HTTP 404 regardless of whether
 * the resource truly does not exist OR exists but belongs to a different
 * user — apps/api/test/ratings-isolation.e2e-spec.ts locks this in. There is
 * deliberately no distinct "forbidden" code/403 status: a 403 would leak that
 * the resource exists (just not owned by the caller), which is exactly the
 * enumeration vector this module's isolation model avoids.
 */
export const RatingErrorCode = {
  /**
   * No `Rating` matches the given id for the authenticated user — either it
   * was never created, it was deleted, or (per the anti-enumeration note
   * above) it belongs to a different user. Also used by
   * `GET /ratings/by-target` when the caller has no rating for that target
   * yet (a functional "not found", not an error condition per se — see
   * get-rating-by-target.use-case.spec.ts's doc comment). Always maps to
   * HTTP 404, never 403.
   */
  RATING_NOT_FOUND: 'RATING_NOT_FOUND',
  /**
   * Thrown by `UpsertRatingUseCase` when the underlying catalog sync
   * (`GetOrSyncShowUseCase` / `GetMovieDetailsUseCase`) reports
   * `{ status: 'not_found' }` for the given tmdbId/showTmdbId — TMDB itself
   * has no such show/movie. Mirrors `TrackingErrorCode.MEDIA_NOT_FOUND` at
   * this module's own boundary (ratings' domain vocabulary never imports
   * catalog's or tracking's error classes directly — see
   * ratings/domain/errors.ts).
   */
  RATING_MEDIA_NOT_FOUND: 'RATING_MEDIA_NOT_FOUND',
  /**
   * The parent show/movie DOES exist and synced successfully, but the
   * requested season/episode number does not exist under it (e.g. rating
   * season 99 of a 3-season show, or episode 50 of a 10-episode season).
   * Distinct from RATING_MEDIA_NOT_FOUND: the media itself resolved fine, only
   * the season/episode NUMBER within it did not.
   */
  RATING_TARGET_NOT_FOUND: 'RATING_TARGET_NOT_FOUND',
  /**
   * Thrown by `UpsertRatingUseCase` when the underlying catalog sync reports
   * `{ status: 'provider_error' }` — TMDB could not be reached. Mirrors
   * `TrackingErrorCode.TMDB_UNAVAILABLE`.
   */
  RATING_PROVIDER_UNAVAILABLE: 'RATING_PROVIDER_UNAVAILABLE',
} as const;

export type RatingErrorCode = (typeof RatingErrorCode)[keyof typeof RatingErrorCode];

export const ratingErrorCodeSchema = z.nativeEnum(RatingErrorCode);

import { z } from 'zod';

/**
 * Stable, machine-readable error codes for the `favorites` module (a simple,
 * unordered per-user set of favorited shows/movies), surfaced as the `code`
 * field of the RFC 7807 problem+json body (see ../errors/problem-details.ts).
 * Mirrors `TrackingErrorCode`'s shape (see tracking-error-code.enum.ts):
 * apps/web branches on a specific failure instead of parsing human-readable
 * `detail` strings, and apps/api's tests/use-cases share this single source
 * of truth.
 *
 * Anti-enumeration note (OWASP A01, ADR-0009 "isolation stricte"): every
 * `*_NOT_FOUND` code below is returned with HTTP 404 regardless of whether the
 * resource truly does not exist OR exists but belongs to a different user —
 * apps/api/test/favorites-isolation.e2e-spec.ts locks this in. There is
 * deliberately no distinct "forbidden" code/403 status: a 403 would leak that
 * the resource exists (just not owned by the caller), which is exactly the
 * enumeration vector this module's isolation model avoids.
 */
export const FavoritesErrorCode = {
  /**
   * No `Favorite` matches the given id for the authenticated user — either it
   * was never created, it was already removed, or (per the anti-enumeration
   * note above) it belongs to a different user. Always maps to HTTP 404,
   * never 403.
   */
  FAVORITE_NOT_FOUND: 'FAVORITE_NOT_FOUND',
  /**
   * Thrown by `AddFavoriteUseCase` when the underlying catalog sync
   * (`GetOrSyncShowUseCase` / `GetMovieDetailsUseCase`) reports
   * `{ status: 'not_found' }` for the given tmdbId — TMDB itself has no such
   * show/movie. Mirrors `TrackingErrorCode.MEDIA_NOT_FOUND` at this module's
   * own boundary (favorites' domain vocabulary never imports catalog's or
   * tracking's error classes directly — see favorites/domain/errors.ts).
   */
  MEDIA_NOT_FOUND: 'MEDIA_NOT_FOUND',
  /**
   * Thrown by `AddFavoriteUseCase` when the underlying catalog sync reports
   * `{ status: 'provider_error' }` — TMDB could not be reached. Mirrors
   * `TrackingErrorCode.TMDB_UNAVAILABLE`.
   */
  TMDB_UNAVAILABLE: 'TMDB_UNAVAILABLE',
} as const;

export type FavoritesErrorCode = (typeof FavoritesErrorCode)[keyof typeof FavoritesErrorCode];

export const favoritesErrorCodeSchema = z.nativeEnum(FavoritesErrorCode);

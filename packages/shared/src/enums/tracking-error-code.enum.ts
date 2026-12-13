import { z } from 'zod';

/**
 * Stable, machine-readable error codes for the `tracking` module (personal
 * progress: tracked shows/movies, episode watch history), surfaced as the
 * `code` field of the RFC 7807 problem+json body (see ../errors/problem-details.ts).
 * Mirrors `CatalogErrorCode`'s shape (see catalog-error-code.enum.ts): apps/web
 * branches on a specific failure instead of parsing human-readable `detail`
 * strings, and apps/api's tests/use-cases share this single source of truth.
 *
 * Anti-enumeration note (OWASP A01, isolation strict per user): every
 * `*_NOT_FOUND` code below is returned with HTTP 404 regardless of whether the
 * resource truly does not exist OR exists but belongs to a different user —
 * apps/api/test/tracking-isolation.e2e-spec.ts locks this in. There is
 * deliberately no distinct "forbidden" code/403 status: a 403 would leak that
 * the resource exists (just not owned by the caller), which is exactly the
 * enumeration vector this module's isolation model avoids.
 */
export const TrackingErrorCode = {
  /**
   * No `TrackedItem` matches the given id for the authenticated user — either
   * it was never created, it was deleted, or (per the anti-enumeration note
   * above) it belongs to a different user. Always maps to HTTP 404, never 403.
   */
  TRACKED_ITEM_NOT_FOUND: 'TRACKED_ITEM_NOT_FOUND',
  /**
   * No `Episode` matches the given id (for mark/unmark-watched, next-episode,
   * or bulk season/up-to-episode operations). Distinct from
   * TRACKED_ITEM_NOT_FOUND: an episode id can be invalid independently of
   * whether its parent TrackedItem exists.
   */
  EPISODE_NOT_FOUND: 'EPISODE_NOT_FOUND',
  /**
   * Thrown by `CreateTrackedItemUseCase` when the underlying catalog
   * sync (`GetOrSyncShowUseCase` / `GetMovieDetailsUseCase`) reports
   * `{ status: 'not_found' }` for the given tmdbId — TMDB itself has no such
   * show/movie. Mirrors `CatalogErrorCode.MEDIA_NOT_FOUND` at this module's
   * own boundary (tracking's domain vocabulary never imports catalog's error
   * classes directly — see tracking/domain/errors.ts).
   */
  MEDIA_NOT_FOUND: 'MEDIA_NOT_FOUND',
  /**
   * Thrown by `CreateTrackedItemUseCase` when the underlying catalog sync
   * reports `{ status: 'provider_error' }` — TMDB could not be reached.
   * Mirrors `CatalogErrorCode.TMDB_UNAVAILABLE`; see that enum's doc comment
   * for why this must never be conflated with MEDIA_NOT_FOUND.
   */
  TMDB_UNAVAILABLE: 'TMDB_UNAVAILABLE',
} as const;

export type TrackingErrorCode = (typeof TrackingErrorCode)[keyof typeof TrackingErrorCode];

export const trackingErrorCodeSchema = z.nativeEnum(TrackingErrorCode);

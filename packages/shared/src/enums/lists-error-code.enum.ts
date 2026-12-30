import { z } from 'zod';

/**
 * Stable, machine-readable error codes for the `lists` module (named, ordered
 * per-user collections of shows/movies), surfaced as the `code` field of the
 * RFC 7807 problem+json body (see ../errors/problem-details.ts). Mirrors
 * `TrackingErrorCode`'s/`FavoritesErrorCode`'s shape.
 *
 * Anti-enumeration note (OWASP A01, ADR-0009 "isolation stricte"): every
 * `*_NOT_FOUND` code below is returned with HTTP 404 regardless of whether the
 * resource truly does not exist OR exists but belongs to a different user —
 * apps/api/test/lists-isolation.e2e-spec.ts locks this in, INCLUDING the
 * "crossed" case (list A belongs to the caller, but the item id given belongs
 * to a DIFFERENT list of that same caller's, or to another list entirely):
 * that also answers LIST_ITEM_NOT_FOUND (404), never a distinct error.
 */
export const ListsErrorCode = {
  /**
   * No `List` matches the given id for the authenticated user — either it was
   * never created, it was deleted, or it belongs to a different user. Always
   * maps to HTTP 404, never 403.
   */
  LIST_NOT_FOUND: 'LIST_NOT_FOUND',
  /**
   * No `ListItem` matches the given id WITHIN the given list — either it was
   * never added, it was removed, or (the "crossed" BOLA case) it belongs to a
   * DIFFERENT list than the one named in the URL, even if that other list
   * also belongs to the same caller. Always 404, never 403.
   */
  LIST_ITEM_NOT_FOUND: 'LIST_ITEM_NOT_FOUND',
  /**
   * Thrown by `CreateListUseCase` when the caller already has a list whose
   * `name` matches the requested one CASE-INSENSITIVELY. Unlike every
   * `*_NOT_FOUND` code above, this is a genuine 409 Conflict — creating a
   * list is not an idempotent "add to a set" operation the way favoriting is
   * (a list's `description`/future items are not fungible with an existing
   * list merely sharing its name), so silently returning the existing list
   * would risk the caller's next mutation clobbering unrelated content.
   */
  DUPLICATE_LIST_NAME: 'DUPLICATE_LIST_NAME',
  /**
   * Thrown by `AddListItemUseCase` when the underlying catalog sync
   * (`GetOrSyncShowUseCase` / `GetMovieDetailsUseCase`) reports
   * `{ status: 'not_found' }` for the given tmdbId. Mirrors
   * `TrackingErrorCode.MEDIA_NOT_FOUND` / `FavoritesErrorCode.MEDIA_NOT_FOUND`
   * at this module's own boundary.
   */
  MEDIA_NOT_FOUND: 'MEDIA_NOT_FOUND',
  LIST_SEASON_REQUIRES_SHOW: 'LIST_SEASON_REQUIRES_SHOW',
  /**
   * Thrown by `AddListItemUseCase` when the underlying catalog sync reports
   * `{ status: 'provider_error' }` — TMDB could not be reached.
   */
  TMDB_UNAVAILABLE: 'TMDB_UNAVAILABLE',
} as const;

export type ListsErrorCode = (typeof ListsErrorCode)[keyof typeof ListsErrorCode];

export const listsErrorCodeSchema = z.nativeEnum(ListsErrorCode);

import { FavoritesErrorCode } from '@bingelog/shared';

/**
 * Domain error vocabulary for the `favorites` module — mirrors
 * apps/api/src/tracking/domain/errors.ts trait for trait: each class carries
 * a stable, machine-readable `code` matching `FavoritesErrorCode` (packages/
 * shared) and an explicit `this.name`. Constructors never take
 * caller-supplied input (anti-enumeration, OWASP A01 / ADR-0009): a 404 for
 * "not found" and a 404 for "belongs to someone else" must be
 * indistinguishable to the caller, both in status code AND in body shape.
 */

export class FavoriteNotFoundError extends Error {
  readonly code = FavoritesErrorCode.FAVORITE_NOT_FOUND;

  constructor() {
    super('No favorite was found.');
    this.name = 'FavoriteNotFoundError';
  }
}

/**
 * Thrown by `AddFavoriteUseCase` when the underlying catalog sync
 * (`GetOrSyncShowUseCase` / `GetMovieDetailsUseCase`) reports
 * `{ status: 'not_found' }` — favorites' own vocabulary for that outcome,
 * kept distinct from catalog's `MediaNotFoundError` so favorites' domain
 * layer never imports catalog's domain error classes (module boundary).
 */
export class FavoriteMediaNotFoundError extends Error {
  readonly code = FavoritesErrorCode.MEDIA_NOT_FOUND;

  constructor() {
    super('No matching title was found.');
    this.name = 'FavoriteMediaNotFoundError';
  }
}

/** Mirrors catalog's TmdbUnavailableError at favorites' own module boundary. */
export class FavoriteProviderUnavailableError extends Error {
  readonly code = FavoritesErrorCode.TMDB_UNAVAILABLE;

  constructor(readonly retryable: boolean) {
    super('The TMDB provider is currently unavailable.');
    this.name = 'FavoriteProviderUnavailableError';
  }
}

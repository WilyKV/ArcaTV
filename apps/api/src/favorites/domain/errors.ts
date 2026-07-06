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

/**
 * Thrown by `PrismaFavoritesRepository.findExisting` (the ADR-0010 "catch
 * P2002" idempotence fallback) when a `CreateFavoriteInput` has NEITHER
 * `showId` NOR `movieId` set — the DB CHECK constraint on `favorites`
 * (prisma/schema.prisma) makes this unreachable in practice, so this signals
 * corrupted/invariant-violating input rather than a legitimate "not found".
 * `code` is intentionally a module-local literal, NOT added to packages/
 * shared's `FavoritesErrorCode` — mirrors `TrackedItemInvariantViolationError`'s
 * precedent (tracking/domain/errors.ts) of a module-local code for a narrow,
 * non-primary error path. Replaces a silent `input.movieId ?? ''` fallback
 * (which would have looked up a favorite by an empty-string movieId,
 * surfacing as an opaque `findUniqueOrThrow` P2025 -> 500) with an explicit,
 * named failure.
 */
export class FavoriteInvariantViolationError extends Error {
  readonly code = 'FAVORITE_INVARIANT_VIOLATION';

  constructor() {
    super('Favorite input violates the show/movie exclusivity invariant.');
    this.name = 'FavoriteInvariantViolationError';
  }
}

import { TrackingErrorCode } from '@bingelog/shared';

/**
 * Domain error vocabulary for the `tracking` module — mirrors
 * apps/api/src/catalog/domain/errors.ts / apps/api/src/account/domain/errors.ts:
 * each class carries a stable, machine-readable `code` matching
 * `TrackingErrorCode` (packages/shared) and an explicit `this.name`.
 * Constructors never take caller-supplied input (anti-enumeration, OWASP
 * A01): a "not found" response is always byte-for-byte identical whether the
 * resource truly doesn't exist or belongs to a different user.
 */

export class TrackedItemNotFoundError extends Error {
  readonly code = TrackingErrorCode.TRACKED_ITEM_NOT_FOUND;

  constructor() {
    super('No tracked item was found.');
    this.name = 'TrackedItemNotFoundError';
  }
}

export class EpisodeNotFoundError extends Error {
  readonly code = TrackingErrorCode.EPISODE_NOT_FOUND;

  constructor() {
    super('No episode was found.');
    this.name = 'EpisodeNotFoundError';
  }
}

/**
 * Thrown by `CreateTrackedItemUseCase` when the underlying catalog sync
 * (`GetOrSyncShowUseCase` / `GetMovieDetailsUseCase`) reports
 * `{ status: 'not_found' }` — tracking's own vocabulary for that outcome,
 * kept distinct from catalog's `MediaNotFoundError` so tracking's domain
 * layer never imports catalog's domain error classes (module boundary).
 */
export class TrackingMediaNotFoundError extends Error {
  readonly code = TrackingErrorCode.MEDIA_NOT_FOUND;

  constructor() {
    super('No matching title was found.');
    this.name = 'TrackingMediaNotFoundError';
  }
}

/** Mirrors catalog's TmdbUnavailableError at tracking's own module boundary. */
export class TrackingProviderUnavailableError extends Error {
  readonly code = TrackingErrorCode.TMDB_UNAVAILABLE;

  constructor(readonly retryable: boolean) {
    super('The TMDB provider is currently unavailable.');
    this.name = 'TrackingProviderUnavailableError';
  }
}

/**
 * review point 4 (invariant guard): thrown by
 * `PrismaTrackingRepository.findTrackedItemTmdbId` if a `TrackedItem` row
 * somehow has neither (or both) of showId/movieId set — the "exactly one of
 * the two" invariant a hand-added DB CHECK constraint (prisma/schema.prisma)
 * is meant to make unreachable. Kept distinct from `TrackedItemNotFoundError`
 * (mapped to 500, not 404, by `TrackingErrorFilter`): this signals corrupted
 * data, not a legitimate "no such tracked item" outcome.
 *
 * `code` is intentionally a module-local literal, NOT added to packages/
 * shared's `TrackingErrorCode` — that enum is this module's PUBLIC
 * cross-cutting error contract (apps/web branches on it;
 * tracking-error-code.enum.spec.ts pins its member count), and this error
 * can never legitimately reach a client (the DB constraint makes it
 * unreachable in practice) — it exists purely so an impossible-in-practice
 * code path fails loudly and by name instead of silently coercing to `''`.
 */
export class TrackedItemInvariantViolationError extends Error {
  readonly code = 'TRACKED_ITEM_INVARIANT_VIOLATION';

  constructor() {
    super('TrackedItem record violates the show/movie exclusivity invariant.');
    this.name = 'TrackedItemInvariantViolationError';
  }
}

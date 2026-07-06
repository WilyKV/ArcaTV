import { CatalogErrorCode } from '@bingelog/shared';

/**
 * Domain error vocabulary for the `catalog` module — mirrors
 * apps/api/src/account/domain/errors.ts: each class carries a stable,
 * machine-readable `code` matching `CatalogErrorCode` (packages/shared) and an
 * explicit `this.name`. Constructors never take caller-supplied input for
 * MediaNotFoundError so a "not found" response is always byte-for-byte
 * identical regardless of what was searched for.
 */

export class MediaNotFoundError extends Error {
  readonly code = CatalogErrorCode.MEDIA_NOT_FOUND;

  constructor() {
    super('No matching title was found.');
    this.name = 'MediaNotFoundError';
  }
}

/**
 * Thrown by the TMDB HTTP client on a transient or permanent provider
 * failure. `retryable` is the field callers (resolution use-cases, the future
 * import pipeline) must branch on: a `TmdbUnavailableError` must never be
 * treated as "this title doesn't exist" (InitialPrompt.md §5: "signaler,
 * ne jamais supprimer silencieusement").
 */
export class TmdbUnavailableError extends Error {
  readonly code = CatalogErrorCode.TMDB_UNAVAILABLE;

  constructor(readonly retryable: boolean) {
    super('The TMDB provider is currently unavailable.');
    this.name = 'TmdbUnavailableError';
  }
}

/**
 * A single plausible-but-not-certain candidate carried by an
 * `AmbiguousMatchError` (see also the domain title-matching policy, which
 * produces the equivalent shape for the by-title resolution path).
 * Deliberately does not include `posterPath`: this is a domain-level error
 * vocabulary, not a presentation DTO.
 */
export interface AmbiguousMatchCandidate {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  mediaType: 'SHOW' | 'MOVIE';
  score: number;
}

/**
 * Thrown when several TMDB candidates are plausible but none clears the
 * confidence threshold — resolution must never silently pick a winner.
 */
export class AmbiguousMatchError extends Error {
  readonly code = CatalogErrorCode.AMBIGUOUS_MATCH;

  constructor(readonly candidates: ReadonlyArray<AmbiguousMatchCandidate>) {
    super('Several plausible matches were found; none is certain enough to auto-select.');
    this.name = 'AmbiguousMatchError';
  }
}

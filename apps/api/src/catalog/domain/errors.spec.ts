import { describe, expect, it } from '@jest/globals';

import { AmbiguousMatchError, MediaNotFoundError, TmdbUnavailableError } from './errors.js';

/**
 * Domain error vocabulary for the `catalog` module — mirrors
 * apps/api/src/account/domain/errors.ts: each class carries a stable,
 * machine-readable `code` matching packages/shared's `CatalogErrorCode`, and
 * an explicit `this.name`. `TmdbUnavailableError` additionally carries
 * `retryable` because distinguishing a transient provider failure from a
 * genuine not-found is CRITICAL for the resolution use-cases: they must
 * never treat "TMDB is down" as "this title doesn't exist" (InitialPrompt.md
 * §5: "signaler, ne jamais supprimer silencieusement").
 *
 * These are the errors the infrastructure layer (TmdbHttpClient) throws and
 * the application layer (resolve-media-by-* / get-or-sync-show use-cases)
 * catches to build a `MatchResult` (see packages/shared's catalog.contract).
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   class MediaNotFoundError extends Error {
 *     readonly code: 'MEDIA_NOT_FOUND';
 *   }
 *
 *   class TmdbUnavailableError extends Error {
 *     readonly code: 'TMDB_UNAVAILABLE';
 *     constructor(retryable: boolean);
 *     readonly retryable: boolean;
 *   }
 *
 *   interface AmbiguousMatchCandidate {
 *     tmdbId: number;
 *     title: string;
 *     originalTitle: string | null;
 *     year: number | null;
 *     mediaType: 'SHOW' | 'MOVIE';
 *     score: number;
 *   }
 *
 *   class AmbiguousMatchError extends Error {
 *     readonly code: 'AMBIGUOUS_MATCH';
 *     constructor(candidates: ReadonlyArray<AmbiguousMatchCandidate>);
 *     readonly candidates: ReadonlyArray<AmbiguousMatchCandidate>;
 *   }
 */

interface AmbiguousMatchCandidate {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  mediaType: 'SHOW' | 'MOVIE';
  score: number;
}

function buildCandidate(overrides: Partial<AmbiguousMatchCandidate> = {}): AmbiguousMatchCandidate {
  return {
    tmdbId: 1,
    title: 'A Star Is Born',
    originalTitle: 'A Star Is Born',
    year: 1976,
    mediaType: 'MOVIE',
    score: 0.7,
    ...overrides,
  };
}

describe('catalog domain errors', () => {
  describe('MediaNotFoundError', () => {
    it('should be an instance of Error carrying the MEDIA_NOT_FOUND code', () => {
      const error = new MediaNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('MEDIA_NOT_FOUND');
    });

    it('should have a non-empty, generic message that does not require caller-supplied input', () => {
      expect(new MediaNotFoundError().message.length).toBeGreaterThan(0);
    });

    it('should produce byte-for-byte identical errors regardless of what was searched for (no query reflected back)', () => {
      const first = new MediaNotFoundError();
      const second = new MediaNotFoundError();

      expect(first.message).toBe(second.message);
    });
  });

  describe('TmdbUnavailableError', () => {
    it('should carry the TMDB_UNAVAILABLE code', () => {
      expect(new TmdbUnavailableError(true).code).toBe('TMDB_UNAVAILABLE');
    });

    it('should expose retryable=true when constructed for a transient failure (timeout, 429, 5xx after retries exhausted)', () => {
      expect(new TmdbUnavailableError(true).retryable).toBe(true);
    });

    it('should expose retryable=false when constructed for a non-retryable failure', () => {
      expect(new TmdbUnavailableError(false).retryable).toBe(false);
    });

    it('should be an instance of Error with a non-empty message', () => {
      const error = new TmdbUnavailableError(true);

      expect(error).toBeInstanceOf(Error);
      expect(error.message.length).toBeGreaterThan(0);
    });
  });

  describe('AmbiguousMatchError', () => {
    it('should carry the AMBIGUOUS_MATCH code and expose the candidate list unchanged', () => {
      const candidates = [
        buildCandidate({ tmdbId: 1, year: 1976 }),
        buildCandidate({ tmdbId: 2, year: 2018 }),
      ];

      const error = new AmbiguousMatchError(candidates);

      expect(error.code).toBe('AMBIGUOUS_MATCH');
      expect(error.candidates).toEqual(candidates);
    });

    it('should accept a single plausible-but-uncertain candidate (ambiguous is not only "several candidates")', () => {
      const candidates = [buildCandidate()];

      const error = new AmbiguousMatchError(candidates);

      expect(error.candidates).toHaveLength(1);
    });

    it('should be an instance of Error with a non-empty, generic message', () => {
      const error = new AmbiguousMatchError([buildCandidate()]);

      expect(error).toBeInstanceOf(Error);
      expect(error.message.length).toBeGreaterThan(0);
    });
  });
});

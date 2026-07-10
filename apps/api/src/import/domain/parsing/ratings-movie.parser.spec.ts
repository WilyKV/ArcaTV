import { describe, expect, it } from '@jest/globals';

import { MAX_SEARCH_QUERY_LENGTH } from '@bingelog/shared';

import { parseMovieRatingRow } from './ratings-movie.parser.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-e (movie ratings parser)
 * ============================================================================
 * Pure domain parser, no I/O, no Prisma — mirrors `movie.parser.ts` /
 * `movie-parser.spec.ts`'s own style (a local `column()` helper reading
 * `row.columns[name] ?? ''`, tolerant, never throws) AND composes the
 * ALREADY-GREEN T-e1 primitives from `./tvtime-rating-score.js`
 * (`convertTvTimeScore`, `extractScoreFromVoteKey` — NOT mocked here, they
 * are pure domain functions, call the real ones exactly like
 * `movie.parser.ts` calls no external collaborator).
 *
 * THIS FILE'S PRODUCTION COUNTERPART DOES NOT EXIST YET:
 *   apps/api/src/import/domain/parsing/ratings-movie.parser.ts
 *
 *   export interface MovieRatingRow {
 *     rowNumber: number;
 *     columns: Record<string, string>;
 *   }
 *   export function parseMovieRatingRow(row: MovieRatingRow): ImportItem
 *
 * ----------------------------------------------------------------------------
 * SOURCE FILE — `ratings-live-votes.csv` (docs/import-schema.md, confirmed
 * against a real export)
 * ----------------------------------------------------------------------------
 * Columns: `uuid, episode_id, movie_name, user_id, vote_key`. There is NO
 * release-year column in this file — unlike `tracking-prod-records.csv`'s
 * `release_date`. This is why the (new) `rated-movie` `ImportItem` variant
 * carries no `releaseYear` field at all: the later T-e orchestrator wiring
 * (`process-import-job.use-case.ts`) is responsible for calling
 * `movieResolverFactory().resolveByTitle(item.movieName, null)` — an
 * explicit `null` year, title-only resolution — see that use-case's own spec
 * for the dedicated test pinning this down. This parser itself has no
 * opinion on resolution; it only produces the normalized item.
 *
 * ----------------------------------------------------------------------------
 * NEW ImportItem VARIANT — the developer must APPEND this to the union in
 * `apps/api/src/import/domain/model/import-item.ts` (do NOT replace any
 * existing member):
 *
 *   | { kind: 'rated-movie'; rowNumber: number; movieName: string; score: number }
 *
 * ----------------------------------------------------------------------------
 * DISPATCH PRIORITY (checked in this order — unambiguous, mirrors
 * `movie.parser.ts`'s own documented ordering discipline):
 * ----------------------------------------------------------------------------
 *   1. `movie_name` empty (after trim) -> `invalid`
 *      (reason mentions "movie_name"). A rating with no movie identity can
 *      never be resolved — this is NOT the same situation as
 *      `movie.parser.ts`'s empty-movie_name -> `ignored` aggregate-row rule:
 *      `ratings-live-votes.csv` has no known "aggregate/total" row
 *      convention documented, so an empty `movie_name` here is treated as
 *      malformed data worth surfacing (`invalid`), not a known, expected
 *      skip (`ignored`).
 *   2. trimmed `movie_name` longer than `MAX_MOVIE_NAME_LENGTH` -> `invalid`
 *      (reason mentions "movie_name" and something conveying
 *      too-long/exceeds) — SAME bound as `movie.parser.ts`'s FIX1
 *      (`MAX_SEARCH_QUERY_LENGTH` from `@bingelog/shared`, currently `200`),
 *      reused rather than re-declared, for the identical downstream reason
 *      (TMDB search-query bound).
 *   3. `extractScoreFromVoteKey(column(row, 'vote_key'))` returns `null` (no
 *      '-' segment at all, or an empty `vote_key`) -> `invalid` (reason
 *      mentions "vote_key").
 *   4. Otherwise, `convertTvTimeScore(extractedSegment)` and dispatch on its
 *      `outcome`:
 *      - `'ignored'` -> `{ kind: 'ignored', rowNumber, reason: <from
 *        convertTvTimeScore's own reason, or your own wording mentioning the
 *        vote_key> }`. This is the expected/common case for a movie the user
 *        never actually rated.
 *      - `'invalid'` -> `{ kind: 'invalid', rowNumber, reason: <...> }` —
 *        out-of-range (`<1` or `>10`) or non-integer trailing segment.
 *      - `'score'` -> `{ kind: 'rated-movie', rowNumber, movieName, score:
 *        result.value }`.
 *
 * Every `reason` string only needs to be `expect.any(String)` in the tests
 * below UNLESS a test explicitly asserts a substring — exact wording is the
 * green-phase developer's call, but must mention the offending column name
 * so an operator reading `ImportRecord.resolution_note` later understands
 * why.
 * ============================================================================
 */

// Kept as an alias of the real shared bound (not re-declared as a literal
// `200`) so this spec cannot silently drift from `MAX_SEARCH_QUERY_LENGTH`
// — same discipline as `movie-parser.spec.ts`.
const MAX_MOVIE_NAME_LENGTH = MAX_SEARCH_QUERY_LENGTH;

function buildMovieRatingRow(columns: Partial<Record<string, string>>, rowNumber = 2) {
  return {
    rowNumber,
    columns: {
      uuid: 'rating-uuid-1',
      episode_id: '',
      movie_name: 'Dune',
      user_id: '99999999',
      vote_key: 'rating-uuid-1-99999999-3',
      ...columns,
    },
  };
}

describe('parseMovieRatingRow', () => {
  describe('valid rows — produces a "rated-movie" item', () => {
    it('returns a rated-movie item carrying the score extracted from the trailing vote_key segment', () => {
      // Arrange
      const row = buildMovieRatingRow({ movie_name: 'Dune', vote_key: 'rating-uuid-1-99999999-3' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result).toEqual({ kind: 'rated-movie', rowNumber: 2, movieName: 'Dune', score: 3 });
    });

    it('is robust to a vote_key whose earlier segments themselves contain internal dashes (e.g. a UUID component)', () => {
      // Arrange
      const row = buildMovieRatingRow({
        movie_name: 'The Matrix',
        vote_key: 'aaaa-bbbb-cccc-99999999-7',
      });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result).toEqual({ kind: 'rated-movie', rowNumber: 2, movieName: 'The Matrix', score: 7 });
    });

    it('accepts the lower bound score "1"', () => {
      // Arrange
      const row = buildMovieRatingRow({ vote_key: 'uuid-99999999-1' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result).toMatchObject({ kind: 'rated-movie', score: 1 });
    });

    it('accepts the upper bound score "10"', () => {
      // Arrange
      const row = buildMovieRatingRow({ vote_key: 'uuid-99999999-10' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result).toMatchObject({ kind: 'rated-movie', score: 10 });
    });
  });

  describe('TV Time "not rated" sentinel — vote_key score "0" is ignored, never an error', () => {
    it('returns "ignored" when the trailing vote_key segment is "0"', () => {
      // Arrange
      const row = buildMovieRatingRow({ vote_key: 'uuid-99999999-0' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('ignored');
      if (result.kind === 'ignored') {
        expect(result.rowNumber).toBe(2);
        expect(result.reason).toEqual(expect.any(String));
      }
    });
  });

  describe('out-of-bounds / non-integer scores — invalid, never clamped, never thrown', () => {
    it('returns "invalid" when the trailing vote_key segment is "11" (above the 1-10 scale)', () => {
      // Arrange
      const row = buildMovieRatingRow({ vote_key: 'uuid-99999999-11' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.any(String));
      }
    });

    it('returns "invalid" when the trailing vote_key segment is non-numeric ("abc")', () => {
      // Arrange
      const row = buildMovieRatingRow({ vote_key: 'uuid-99999999-abc' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
    });

    it('returns "invalid" when the trailing vote_key segment is fractional ("5.5")', () => {
      // Arrange
      const row = buildMovieRatingRow({ vote_key: 'uuid-99999999-5.5' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
    });
  });

  describe('malformed vote_key — no trailing score segment at all', () => {
    it('returns "invalid" when vote_key has no "-" to split on', () => {
      // Arrange
      const row = buildMovieRatingRow({ vote_key: 'novotedashatall' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('vote_key'));
      }
    });

    it('returns "invalid" when vote_key is empty', () => {
      // Arrange
      const row = buildMovieRatingRow({ vote_key: '' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
    });
  });

  describe('movie_name validation', () => {
    it('returns "invalid" when movie_name is empty', () => {
      // Arrange
      const row = buildMovieRatingRow({ movie_name: '' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.rowNumber).toBe(2);
        expect(result.reason).toEqual(expect.stringContaining('movie_name'));
      }
    });

    it('returns "invalid" when movie_name is whitespace-only', () => {
      // Arrange
      const row = buildMovieRatingRow({ movie_name: '   ' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
    });

    it('returns "rated-movie" when movie_name is exactly MAX_MOVIE_NAME_LENGTH characters (boundary: at the bound is OK)', () => {
      // Arrange
      const movieName = 'A'.repeat(MAX_MOVIE_NAME_LENGTH);
      const row = buildMovieRatingRow({ movie_name: movieName });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result).toEqual({ kind: 'rated-movie', rowNumber: 2, movieName, score: 3 });
    });

    it('returns "invalid" when movie_name is MAX_MOVIE_NAME_LENGTH + 1 characters (one over the bound)', () => {
      // Arrange
      const movieName = 'B'.repeat(MAX_MOVIE_NAME_LENGTH + 1);
      const row = buildMovieRatingRow({ movie_name: movieName });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('movie_name'));
      }
    });

    it('returns "invalid" for a grossly oversized movie_name, never throwing', () => {
      // Arrange
      const movieName = 'C'.repeat(5000);
      const row = buildMovieRatingRow({ movie_name: movieName });

      // Act & Assert
      expect(() => parseMovieRatingRow(row)).not.toThrow();
      expect(parseMovieRatingRow(row).kind).toBe('invalid');
    });

    it('takes movie_name-empty priority over an otherwise-malformed vote_key (deterministic ordering, not an accidental fallthrough)', () => {
      // Arrange — both movie_name AND vote_key are individually invalid;
      // the movie_name check must win (checked first).
      const row = buildMovieRatingRow({ movie_name: '', vote_key: 'novotedashatall' });

      // Act
      const result = parseMovieRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('movie_name'));
      }
    });
  });

  it('never throws for any combination of malformed columns', () => {
    // Arrange
    const malformedRows = [
      buildMovieRatingRow({ movie_name: '', vote_key: '' }),
      buildMovieRatingRow({ movie_name: '   ', vote_key: 'no-dash-score' }),
      buildMovieRatingRow({ vote_key: 'uuid-99999999-NaN' }),
      buildMovieRatingRow({ vote_key: 'uuid-99999999--2' }),
    ];

    // Act & Assert
    for (const row of malformedRows) {
      expect(() => parseMovieRatingRow(row)).not.toThrow();
    }
  });
});

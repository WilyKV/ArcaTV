import { describe, expect, it } from '@jest/globals';

import { parseEpisodeRatingRow } from './ratings-episode.parser.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-e (episode ratings parser)
 * ============================================================================
 * Pure domain parser, no I/O, no Prisma — mirrors `tracking-v2.parser.ts`'s
 * `parseWatchEpisodeRow` tolerance style (`parsePositiveIntegerColumn`:
 * missing/non-numeric -> `null` -> `invalid`, never a silent `0` default —
 * UNLIKE `movie.parser.ts`'s deliberately tolerant `watch_count`, because
 * here `seasonNumber`/`episodeNumber` are load-bearing identity fields, not
 * a secondary status hint) AND composes the ALREADY-GREEN T-e1 primitives
 * from `./tvtime-rating-score.js` (`convertTvTimeScore`,
 * `extractScoreFromVoteKey` — NOT mocked, call the real ones).
 *
 * THIS FILE'S PRODUCTION COUNTERPART DOES NOT EXIST YET:
 *   apps/api/src/import/domain/parsing/ratings-episode.parser.ts
 *
 *   export interface EpisodeRatingRow {
 *     rowNumber: number;
 *     columns: Record<string, string>;
 *   }
 *   export function parseEpisodeRatingRow(row: EpisodeRatingRow): ImportItem
 *
 * ----------------------------------------------------------------------------
 * SOURCE FILE — `ratings-3-prod-episode_votes.csv` (docs/import-schema.md,
 * confirmed against a real export)
 * ----------------------------------------------------------------------------
 * Columns: `episode_id, vote_key, series_name, season_number, episode_number,
 * user_id`. CRITICALLY: there is NO show-TVDB-id column in this file (no
 * `s_id` equivalent) — unlike `tracking-prod-records-v2.csv`'s
 * `watch-episode-*` rows. VALIDATED PRODUCT DECISION (see
 * `process-import-job.use-case.spec.ts`'s own T-e NOTE for the orchestrator
 * side of this): episode ratings are therefore NOT resolvable against the
 * catalog in M1 — every `rated-episode` item this parser produces will be
 * unconditionally marked `UNRESOLVED` by the orchestrator, regardless of
 * whether `seriesName` happens to match a known show. This parser itself has
 * NO knowledge of that downstream fate — it only produces the normalized
 * item, carrying the score anyway (never silently dropped, InitialPrompt.md
 * §5 "robustesse" — the score is genuine, reportable data even though M1
 * cannot yet resolve WHERE to attach it).
 *
 * ----------------------------------------------------------------------------
 * NEW ImportItem VARIANT — the developer must APPEND this to the union in
 * `apps/api/src/import/domain/model/import-item.ts` (do NOT replace any
 * existing member):
 *
 *   | {
 *       kind: 'rated-episode';
 *       rowNumber: number;
 *       seriesName: string;
 *       seasonNumber: number;
 *       episodeNumber: number;
 *       score: number;
 *     }
 *
 * `seriesName` is a plain pass-through of the `series_name` column (like
 * `tracking-v2.parser.ts`'s `watched-episode`/`followed-series` — no
 * emptiness validation on its own; an empty `series_name` still produces a
 * `rated-episode` item, since it plays no role in this parser's own
 * validity — only `seasonNumber`/`episodeNumber`/the score do).
 *
 * ----------------------------------------------------------------------------
 * DISPATCH PRIORITY (checked in this order — mirrors
 * `parseWatchEpisodeRow`'s own field-by-field `null`-checking style):
 * ----------------------------------------------------------------------------
 *   1. `season_number` missing or non-numeric (via a
 *      `parsePositiveIntegerColumn`-style helper, tolerant of leading/
 *      trailing whitespace, rejecting anything that isn't `^\d+$` once
 *      trimmed) -> `invalid` (reason mentions "season_number").
 *   2. `episode_number` missing or non-numeric, same helper -> `invalid`
 *      (reason mentions "episode_number").
 *   3. `extractScoreFromVoteKey(column(row, 'vote_key'))` returns `null` ->
 *      `invalid` (reason mentions "vote_key").
 *   4. Otherwise, `convertTvTimeScore(extractedSegment)`, dispatched exactly
 *      like `ratings-movie.parser.ts`:
 *      - `'ignored'` -> `{ kind: 'ignored', rowNumber, reason: <...> }`.
 *      - `'invalid'` -> `{ kind: 'invalid', rowNumber, reason: <...> }`.
 *      - `'score'` -> `{ kind: 'rated-episode', rowNumber, seriesName,
 *        seasonNumber, episodeNumber, score: result.value }`.
 *
 * Every `reason` string only needs to be `expect.any(String)` in the tests
 * below UNLESS a test explicitly asserts a substring.
 * ============================================================================
 */

function buildEpisodeRatingRow(columns: Partial<Record<string, string>>, rowNumber = 2) {
  return {
    rowNumber,
    columns: {
      episode_id: '999',
      vote_key: 'rating-uuid-1-99999999-3',
      series_name: 'Breaking Bad',
      season_number: '2',
      episode_number: '5',
      user_id: '99999999',
      ...columns,
    },
  };
}

describe('parseEpisodeRatingRow', () => {
  describe('valid rows — produces a "rated-episode" item, score carried through even though M1 cannot resolve it', () => {
    it('returns a rated-episode item with the score extracted from the trailing vote_key segment', () => {
      // Arrange
      const row = buildEpisodeRatingRow({
        series_name: 'Breaking Bad',
        season_number: '2',
        episode_number: '5',
        vote_key: 'uuid-99999999-3',
      });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result).toEqual({
        kind: 'rated-episode',
        rowNumber: 2,
        seriesName: 'Breaking Bad',
        seasonNumber: 2,
        episodeNumber: 5,
        score: 3,
      });
    });

    it('is robust to a vote_key whose earlier segments themselves contain internal dashes', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ vote_key: 'aaaa-bbbb-cccc-99999999-8' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result).toMatchObject({ kind: 'rated-episode', score: 8 });
    });

    it('accepts season 0 ("specials") with no special-casing, same as tracking-v2.parser', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ season_number: '0', episode_number: '1', vote_key: 'uuid-99999999-5' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result).toMatchObject({ kind: 'rated-episode', seasonNumber: 0, episodeNumber: 1, score: 5 });
    });

    it('accepts the lower bound score "1"', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ vote_key: 'uuid-99999999-1' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result).toMatchObject({ kind: 'rated-episode', score: 1 });
    });

    it('accepts the upper bound score "10"', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ vote_key: 'uuid-99999999-10' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result).toMatchObject({ kind: 'rated-episode', score: 10 });
    });

    it('passes an empty series_name through unchanged (no emptiness validation of its own)', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ series_name: '' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result).toMatchObject({ kind: 'rated-episode', seriesName: '' });
    });
  });

  describe('TV Time "not rated" sentinel — vote_key score "0" is ignored, never an error', () => {
    it('returns "ignored" when the trailing vote_key segment is "0"', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ vote_key: 'uuid-99999999-0' });

      // Act
      const result = parseEpisodeRatingRow(row);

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
      const row = buildEpisodeRatingRow({ vote_key: 'uuid-99999999-11' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.any(String));
      }
    });

    it('returns "invalid" when the trailing vote_key segment is non-numeric ("abc")', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ vote_key: 'uuid-99999999-abc' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
    });

    it('returns "invalid" when the trailing vote_key segment is fractional ("5.5")', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ vote_key: 'uuid-99999999-5.5' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
    });
  });

  describe('malformed vote_key — no trailing score segment at all', () => {
    it('returns "invalid" when vote_key has no "-" to split on', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ vote_key: 'novotedashatall' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('vote_key'));
      }
    });

    it('returns "invalid" when vote_key is empty', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ vote_key: '' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
    });
  });

  describe('season_number / episode_number validation (tolerance consistent with tracking-v2.parser)', () => {
    it('returns "invalid" when season_number is non-numeric', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ season_number: 'not-a-number' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.rowNumber).toBe(2);
        expect(result.reason).toEqual(expect.stringContaining('season_number'));
      }
    });

    it('returns "invalid" when season_number is missing entirely', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ season_number: '' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('season_number'));
      }
    });

    it('returns "invalid" when episode_number is non-numeric', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ episode_number: 'not-a-number' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('episode_number'));
      }
    });

    it('returns "invalid" when episode_number is missing entirely', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ episode_number: '' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('episode_number'));
      }
    });

    it('checks season_number before episode_number (deterministic ordering when both are malformed)', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ season_number: 'garbage', episode_number: 'also-garbage' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('season_number'));
      }
    });

    it('checks season_number/episode_number before the vote_key (a malformed season_number wins over a malformed vote_key)', () => {
      // Arrange
      const row = buildEpisodeRatingRow({ season_number: 'garbage', vote_key: 'no-dash-here' });

      // Act
      const result = parseEpisodeRatingRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.reason).toEqual(expect.stringContaining('season_number'));
      }
    });
  });

  it('never throws for any combination of malformed columns', () => {
    // Arrange
    const malformedRows = [
      buildEpisodeRatingRow({ season_number: '', episode_number: '', vote_key: '' }),
      buildEpisodeRatingRow({ season_number: 'x', vote_key: 'no-dash-score' }),
      buildEpisodeRatingRow({ vote_key: 'uuid-99999999-NaN' }),
      buildEpisodeRatingRow({ vote_key: 'uuid-99999999--2' }),
    ];

    // Act & Assert
    for (const row of malformedRows) {
      expect(() => parseEpisodeRatingRow(row)).not.toThrow();
    }
  });
});

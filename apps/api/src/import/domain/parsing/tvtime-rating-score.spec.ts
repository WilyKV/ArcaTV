import { describe, expect, it } from '@jest/globals';

import { convertTvTimeScore, extractScoreFromVoteKey, type TvTimeScoreResult } from './tvtime-rating-score.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-e1 (rating score conversion)
 * ============================================================================
 * Pure domain functions, no I/O, no Prisma, no NestJS DI — sibling in spirit
 * to `tvtime-movie-to-track-status.ts` (same "pure mapping, PRODUCT DECISION
 * documented, never throws" style). NEITHER of these functions exists yet;
 * this whole file is genuinely RED until the green-phase developer creates:
 *
 *   apps/api/src/import/domain/parsing/tvtime-rating-score.ts
 *
 *   export type TvTimeScoreResult =
 *     | { outcome: 'score'; value: number }
 *     | { outcome: 'ignored'; reason: string }
 *     | { outcome: 'invalid'; reason: string };
 *
 *   export function convertTvTimeScore(rawScore: string): TvTimeScoreResult
 *   export function extractScoreFromVoteKey(voteKey: string): string | null
 *
 * ----------------------------------------------------------------------------
 * 1. SCALE — CONFIRMED, do not re-derive from memory
 * ----------------------------------------------------------------------------
 * `packages/shared/src/contracts/ratings.contract.ts`:
 *   `MIN_RATING_SCORE = 1`, `MAX_RATING_SCORE = 10`,
 *   `ratingScoreSchema = z.number().int().min(1).max(10)`.
 * TV Time's own export uses the SAME 1-10 integer range for a real vote
 * (0 is TV Time's own "not rated" sentinel, never a persisted `Rating.score`
 * — persisting `score: 0` would violate `ratingScoreSchema`'s `min(1)` and
 * must never happen).
 *
 * ----------------------------------------------------------------------------
 * 2. PRODUCT DECISION (reversible, mirrors `mapTvTimeMovieToTrackStatus`'s
 *    own "PRODUCT DECISION" doc-comment convention) — PASSTHROUGH, not
 *    rescale
 * ----------------------------------------------------------------------------
 * Because the source scale (1-10) and the internal scale (1-10) are
 * IDENTICAL, `convertTvTimeScore` is a passthrough/validator, not a
 * mathematical conversion. This is a deliberate, explicit product decision,
 * not an accident of "the two scales happen to match": out-of-range values
 * are REJECTED (`'invalid'`), never silently clamped into range (e.g. `'11'`
 * must NOT become `10` — InitialPrompt.md §5 "robustesse": a value that
 * cannot be represented faithfully is reported, never guessed at). This is
 * reversible: if a future TV Time export sample reveals a different source
 * scale (e.g. 1-5 stars), this function's body changes, but its call sites
 * and `TvTimeScoreResult` shape should not need to.
 *
 * Three-way outcome, deliberately NOT a two-way (valid/invalid) result:
 *   - `'score'`  — a genuine 1-10 rating to persist as `Rating.score`.
 *   - `'ignored'` — TV Time's own "not rated" sentinel (`'0'`) or a blank
 *     field (`''` after trim). This is NOT an error — it is the expected,
 *     common case for every show/episode/movie the user never rated. The
 *     caller (a later tranche's ratings parser/dispatcher) should route this
 *     to the SAME `ImportItem` `{ kind: 'ignored', ... }` variant used
 *     elsewhere in this module (see T-e0 above and
 *     `domain/model/import-item.ts`) — never `'invalid'`, which is reserved
 *     for genuinely malformed data worth surfacing to the user as a report
 *     line.
 *   - `'invalid'` — malformed or out-of-bounds: non-integer text, or an
 *     integer outside `[1, 10]`. This DOES deserve to surface as an
 *     `UNRESOLVED`/report-worthy row later — TV Time exported something a
 *     1-10 scale cannot represent, which is worth an operator/user knowing
 *     about, unlike the expected-and-common `'ignored'` case above.
 *
 * Both `'ignored'` and `'invalid'` carry a `reason: string` — exact wording
 * is the green-phase developer's call (tests below assert `expect.any(String)`
 * except where a specific value is called out), but each reason must clearly
 * explain WHY (mentioning the raw input helps whoever reads an
 * `ImportRecord.note` later).
 *
 * ----------------------------------------------------------------------------
 * 3. `extractScoreFromVoteKey` — last '-'-delimited segment, robust to
 *    internal dashes (e.g. a UUID component)
 * ----------------------------------------------------------------------------
 * TV Time's ratings export encodes the vote's target AND score together in
 * one `vote_key` column value (exact source column name to be confirmed
 * against a real ratings CSV sample in a later T-e tranche — this function
 * only needs a raw string, it does not know or care about CSV columns). The
 * score is always the LAST '-'-delimited segment, so this function must
 * split on '-' and take the LAST element — never assume a fixed number of
 * dashes/segments, since some `vote_key` values embed a UUID (which itself
 * contains multiple internal dashes) before the trailing score segment.
 * Returns `null` (never throws, never returns `''` silently mistaken for a
 * real value) when there is no '-' to split on at all, or when `voteKey` is
 * empty.
 *
 * ----------------------------------------------------------------------------
 * 4. BOTH FUNCTIONS ARE PURE AND NEVER THROW
 * ----------------------------------------------------------------------------
 * Same "tolerant, never throws" convention as `parseTvTimeDate`
 * (`domain/parsing/date.util.ts`) and every other tolerant parser in this
 * module — malformed input is reported via the return value's `outcome`/
 * `null`, never via an exception. `convertTvTimeScore` and
 * `extractScoreFromVoteKey` are typically composed by a later tranche's
 * ratings row parser as:
 *   `convertTvTimeScore(rawScoreColumn)` directly, OR
 *   `convertTvTimeScore(extractScoreFromVoteKey(voteKeyColumn) ?? '')`
 * depending on which export file/column actually carries the raw score —
 * NOT settled by this tranche, deliberately left to whichever later tranche
 * wires an actual ratings-CSV parser around these two primitives.
 * ============================================================================
 */

describe('convertTvTimeScore', () => {
  describe('valid in-range scores', () => {
    it('converts "3" to a score of 3', () => {
      // Arrange
      const rawScore = '3';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      const expected: TvTimeScoreResult = { outcome: 'score', value: 3 };
      expect(result).toEqual(expected);
    });

    it('converts the lower bound "1" to a score of 1', () => {
      // Arrange
      const rawScore = '1';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result).toEqual({ outcome: 'score', value: 1 });
    });

    it('converts the upper bound "10" to a score of 10', () => {
      // Arrange
      const rawScore = '10';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result).toEqual({ outcome: 'score', value: 10 });
    });

    it('converts "7" to a score of 7', () => {
      // Arrange
      const rawScore = '7';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result).toEqual({ outcome: 'score', value: 7 });
    });
  });

  describe('"not rated" sentinel — ignored, never an error', () => {
    it('treats "0" as ignored (TV Time\'s own "not rated" sentinel), never as a score of 0', () => {
      // Arrange
      const rawScore = '0';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('ignored');
      expect((result as Extract<TvTimeScoreResult, { outcome: 'ignored' }>).reason).toEqual(expect.any(String));
    });

    it('treats an empty string as ignored', () => {
      // Arrange
      const rawScore = '';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('ignored');
    });

    it('treats a whitespace-only string as ignored (trimmed before the "0 or empty" check)', () => {
      // Arrange
      const rawScore = '   ';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('ignored');
    });

    it('never produces a "score" outcome with value 0 — a persisted Rating.score of 0 would violate ratingScoreSchema.min(1)', () => {
      // Arrange
      const rawScore = '0';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result).not.toEqual({ outcome: 'score', value: 0 });
    });
  });

  describe('out-of-bounds integers — invalid, never clamped', () => {
    it('rejects "11" as invalid rather than clamping it to 10', () => {
      // Arrange
      const rawScore = '11';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('invalid');
      expect((result as Extract<TvTimeScoreResult, { outcome: 'invalid' }>).reason).toEqual(expect.any(String));
      expect(result).not.toEqual({ outcome: 'score', value: 10 });
    });

    it('rejects "-2" as invalid rather than clamping it to 1', () => {
      // Arrange
      const rawScore = '-2';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('invalid');
      expect(result).not.toEqual({ outcome: 'score', value: 1 });
    });

    it('rejects "100" as invalid', () => {
      // Arrange
      const rawScore = '100';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('invalid');
    });
  });

  describe('non-integer input — invalid', () => {
    it('rejects "5.5" as invalid (fractional, not an integer score)', () => {
      // Arrange
      const rawScore = '5.5';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('invalid');
      expect((result as Extract<TvTimeScoreResult, { outcome: 'invalid' }>).reason).toEqual(expect.any(String));
    });

    it('rejects "abc" as invalid (not numeric at all)', () => {
      // Arrange
      const rawScore = 'abc';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('invalid');
    });

    it('rejects "3,5" as invalid (comma decimal separator is not a parseable integer)', () => {
      // Arrange
      const rawScore = '3,5';

      // Act
      const result = convertTvTimeScore(rawScore);

      // Assert
      expect(result.outcome).toBe('invalid');
    });
  });

  it('never throws for any string input, however malformed', () => {
    // Arrange
    const malformedInputs = ['', '0', '11', '-2', '5.5', 'abc', '   ', 'NaN', 'Infinity', '١٠'];

    // Act & Assert
    for (const rawScore of malformedInputs) {
      expect(() => convertTvTimeScore(rawScore)).not.toThrow();
    }
  });
});

describe('extractScoreFromVoteKey', () => {
  it('extracts the last "-"-delimited segment as the score for a simple vote_key', () => {
    // Arrange
    const voteKey = '700001-99999999-3';

    // Act
    const result = extractScoreFromVoteKey(voteKey);

    // Assert
    expect(result).toBe('3');
  });

  it('extracts the trailing score segment even when earlier segments themselves contain internal dashes (e.g. a UUID component)', () => {
    // Arrange
    const voteKey = 'aaaa-bbbb-cccc-99999999-3';

    // Act
    const result = extractScoreFromVoteKey(voteKey);

    // Assert
    expect(result).toBe('3');
  });

  it('returns null for a vote_key with no dash at all', () => {
    // Arrange
    const voteKey = 'novotedashatall';

    // Act
    const result = extractScoreFromVoteKey(voteKey);

    // Assert
    expect(result).toBeNull();
  });

  it('returns null for an empty vote_key', () => {
    // Arrange
    const voteKey = '';

    // Act
    const result = extractScoreFromVoteKey(voteKey);

    // Assert
    expect(result).toBeNull();
  });

  it('never throws for any string input, however malformed', () => {
    // Arrange
    const malformedInputs = ['', '-', '--', 'no-dash-but-has-one', '   ', '-3'];

    // Act & Assert
    for (const voteKey of malformedInputs) {
      expect(() => extractScoreFromVoteKey(voteKey)).not.toThrow();
    }
  });
});

import { describe, expect, it } from '@jest/globals';

import { mapTvTimeMovieToTrackStatus } from './tvtime-movie-to-track-status.js';

/**
 * ============================================================================
 * RED PHASE — bug fix: movie import-status signal moves from `watchCount`
 * (number) to `movieType` (string), tranche "import integrity: movie status"
 * ============================================================================
 * WHY THIS IS RED RIGHT NOW: the current production code
 * (`tvtime-movie-to-track-status.ts`) still exports
 * `mapTvTimeMovieToTrackStatus(watchCount: number): TrackStatus`. Every test
 * below calls it with a STRING argument (`'watch'`, `'towatch'`, `'follow'`,
 * `''`, an unknown value) — this alone makes the whole file fail to
 * type-check against the current signature, and even if TypeScript were
 * bypassed, the current `watchCount >= 1` implementation would coerce any
 * non-empty string to `NaN >= 1` (false) or otherwise misbehave. Every
 * assertion in this file is intentionally failing until the green-phase
 * developer changes the production signature to
 * `mapTvTimeMovieToTrackStatus(movieType: string): TrackStatus`.
 *
 * ----------------------------------------------------------------------------
 * BUG BEING FIXED (CLAUDE.md priority #1 — fiabilité de l'import)
 * ----------------------------------------------------------------------------
 * The real TV Time GDPR export (`tracking-prod-records.csv`,
 * docs/import-schema.md §3.2) NEVER populates `watch_count` — it is
 * empty/blank on every single row of a real export. The OLD mapping
 * (`watchCount >= 1 ? COMPLETED : PLANNED`) therefore always received `0`
 * (via `parseMovieRow`'s tolerant `watch_count` default), so EVERY movie —
 * including ones the user had genuinely already watched — was imported as
 * PLANNED ("à voir"), never COMPLETED. This is a data-integrity regression:
 * users lose their watched-movie history on import.
 *
 * THE REAL SIGNAL, confirmed against a real export sample
 * (`tracking-prod-records.csv`, 334 rows inspected):
 *   - `type='watch'` (97 rows, ALL with a non-empty `watch_date_range_key`)
 *     -> the movie was actually watched -> TrackStatus.COMPLETED.
 *   - `type='towatch'` (71 rows) -> explicit watchlist entry -> PLANNED.
 *   - `type='follow'` (166 rows, none carry a watch date) -> PLANNED. This is
 *     a PRODUCT DECISION, not a fact read off the export: `follow` rows carry
 *     no watch-date signal at all, so we deliberately do NOT infer "watched"
 *     from a `follow` row, however old or however many rewatch counts it may
 *     carry — absence of a watch date means "do not fabricate a completed
 *     watch". Reversible if a richer signal is found later.
 *   - `type='list'` rows never reach this function — they are `ignored`
 *     upstream, by `movie.parser.ts`'s dispatch priority (unchanged by this
 *     fix).
 *   - empty/unknown `type` (defensive only — should not occur for a
 *     `watched-movie` item once the parser is fixed, since `list` and empty
 *     `movie_name` are filtered out earlier) -> PLANNED, the same safe
 *     default as before.
 *
 * MAPPING RULE — NEW SOURCE OF TRUTH:
 *   `movieType === 'watch'` -> TrackStatus.COMPLETED
 *   anything else (`'towatch'`, `'follow'`, `''`, unrecognized) -> TrackStatus.PLANNED
 *   Never WATCHING, PAUSED, or DROPPED — same invariant as before, only the
 *   INPUT signal changed.
 *
 * `movieType` is expected to already be TRIMMED by `movie.parser.ts` (see
 * `movie-parser.spec.ts`'s new `movieType` assertions) — this function does
 * not need to re-trim, but it also must not choke on an un-trimmed or
 * garbage string: it never throws, exactly like the OLD implementation.
 *
 * Values confirmed against the REAL enum (not memory):
 *   `packages/shared/src/enums/track-status.enum.ts` exports `TrackStatus`
 *   with PLANNED / WATCHING / PAUSED / COMPLETED / DROPPED.
 * ============================================================================
 */

describe('mapTvTimeMovieToTrackStatus', () => {
  it("maps movieType 'watch' to COMPLETED (the movie was genuinely watched)", () => {
    // Arrange
    const movieType = 'watch';

    // Act
    const result = mapTvTimeMovieToTrackStatus(movieType);

    // Assert
    expect(result).toBe('COMPLETED');
  });

  it("maps movieType 'towatch' to PLANNED (explicit watchlist entry)", () => {
    // Arrange
    const movieType = 'towatch';

    // Act
    const result = mapTvTimeMovieToTrackStatus(movieType);

    // Assert
    expect(result).toBe('PLANNED');
  });

  it("maps movieType 'follow' to PLANNED — PRODUCT DECISION: a follow row carries no watch-date signal, so absence of a watch date is never treated as watched", () => {
    // Arrange
    const movieType = 'follow';

    // Act
    const result = mapTvTimeMovieToTrackStatus(movieType);

    // Assert
    expect(result).toBe('PLANNED');
  });

  it('maps an empty movieType to PLANNED (safe default — no signal at all)', () => {
    // Arrange
    const movieType = '';

    // Act
    const result = mapTvTimeMovieToTrackStatus(movieType);

    // Assert
    expect(result).toBe('PLANNED');
  });

  it('maps an unrecognized/garbage movieType to PLANNED (safe default, never throws)', () => {
    // Arrange
    const movieType = 'some-future-tv-time-type-nobody-has-seen-yet';

    // Act
    const result = mapTvTimeMovieToTrackStatus(movieType);

    // Assert
    expect(result).toBe('PLANNED');
  });

  it('never returns WATCHING, PAUSED, or DROPPED — a movie movieType carries no signal for those states', () => {
    // Arrange
    const movieTypes = ['watch', 'towatch', 'follow', '', 'garbage'];

    // Act
    const results = movieTypes.map((movieType) => mapTvTimeMovieToTrackStatus(movieType));

    // Assert
    expect(results).not.toContain('WATCHING');
    expect(results).not.toContain('PAUSED');
    expect(results).not.toContain('DROPPED');
  });

  it("regression guard for the bug being fixed: a high legacy-looking watch_count must NOT make a 'follow' row COMPLETED — only movieType drives the decision now", () => {
    // Arrange — this movieType corresponds to a real export row that USED TO
    // (incorrectly, under the old watchCount-based mapping) look "watched"
    // if watch_count had ever been populated. The function no longer takes
    // watchCount at all, so there is nothing left to fool it with — this
    // test simply pins down that 'follow' alone is never enough to produce
    // COMPLETED, regardless of any other legacy column.
    const movieType = 'follow';

    // Act
    const result = mapTvTimeMovieToTrackStatus(movieType);

    // Assert
    expect(result).toBe('PLANNED');
  });
});

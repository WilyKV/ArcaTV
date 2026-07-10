import { describe, expect, it } from '@jest/globals';

import { mapTvTimeMovieToTrackStatus } from './tvtime-movie-to-track-status.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-d1 (movie status mapping)
 * ============================================================================
 * Pure domain function, no I/O — sibling of
 * `apps/api/src/import/domain/tvtime-status-to-track-status.ts`, but for
 * movies rather than series follow-status.
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   // apps/api/src/import/domain/tvtime-movie-to-track-status.ts
 *   import type { TrackStatus } from '@bingelog/shared';
 *
 *   export function mapTvTimeMovieToTrackStatus(watchCount: number): TrackStatus
 *
 * SOURCE OF THE INPUT VALUE: `watchCount` on the `watched-movie` `ImportItem`
 * variant produced by `movie.parser.ts` (see `movie-parser.spec.ts`) — that
 * parser guarantees `watchCount` is always a non-negative integer (it
 * defaults to `0` rather than ever producing `NaN` or a negative number), so
 * this function does NOT need to defend against malformed input the way
 * `mapTvTimeStatusToTrackStatus` defends against an unrecognized follow
 * status string. No `UnknownTvTime*Error` counterpart exists for this
 * function — do not add one, and do NOT throw here.
 *
 * MAPPING RULE — PRODUCT DECISION, DEFAULT, REVERSIBLE:
 *   `watchCount >= 1` -> `TrackStatus.COMPLETED`
 *   `watchCount === 0` (or any watchCount < 1, defensively) -> `TrackStatus.PLANNED`
 *
 *   This is a deliberately simple default: TV Time's legacy movie export
 *   (`tracking-prod-records.csv`, docs/import-schema.md §3.2) has no
 *   separate "watchlist" vs "watched" flag for movies the way series rows
 *   have `is_for_later` — `watch_count` is the only signal available. "At
 *   least one recorded watch" is treated as COMPLETED (the movie was seen
 *   at least once); "zero watches" is treated as PLANNED (tracked/followed,
 *   not yet watched). This is a PRODUCT decision, not a fact pulled from the
 *   export schema, and is explicitly REVERSIBLE if user feedback or a richer
 *   sample export later reveals a better signal (e.g. a `type` value
 *   distinguishing "want to watch" from "watched") — do not treat this
 *   mapping as load-bearing for anything beyond this tranche without
 *   revisiting it.
 *
 * Values confirmed against the REAL enum (not memory):
 *   `packages/shared/src/enums/track-status.enum.ts` exports `TrackStatus`
 *   with PLANNED / WATCHING / PAUSED / COMPLETED / DROPPED. This function
 *   only ever returns PLANNED or COMPLETED — never WATCHING, PAUSED, or
 *   DROPPED (a movie import row carries no signal for those three states).
 * ============================================================================
 */

describe('mapTvTimeMovieToTrackStatus', () => {
  it('maps watchCount 0 to PLANNED', () => {
    // Arrange
    const watchCount = 0;

    // Act
    const result = mapTvTimeMovieToTrackStatus(watchCount);

    // Assert
    expect(result).toBe('PLANNED');
  });

  it('maps watchCount 1 to COMPLETED', () => {
    // Arrange
    const watchCount = 1;

    // Act
    const result = mapTvTimeMovieToTrackStatus(watchCount);

    // Assert
    expect(result).toBe('COMPLETED');
  });

  it('maps watchCount 5 to COMPLETED', () => {
    // Arrange
    const watchCount = 5;

    // Act
    const result = mapTvTimeMovieToTrackStatus(watchCount);

    // Assert
    expect(result).toBe('COMPLETED');
  });

  it('never returns WATCHING, PAUSED, or DROPPED — a movie watchCount carries no signal for those states', () => {
    const results = [
      mapTvTimeMovieToTrackStatus(0),
      mapTvTimeMovieToTrackStatus(1),
      mapTvTimeMovieToTrackStatus(5),
    ];

    expect(results).not.toContain('WATCHING');
    expect(results).not.toContain('PAUSED');
    expect(results).not.toContain('DROPPED');
  });
});

import { describe, expect, it } from '@jest/globals';

import { calculateShowProgress } from './progress-policy.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure domain policy — no I/O. Backs `GetProgressUseCase`'s show branch (see
 * get-progress.use-case.spec.ts). Movies have no equivalent: a movie's
 * "progress" is its `TrackStatus` alone (InitialPrompt.md tracking decision:
 * "films : pas de progression % (statut seul)"), so there is no
 * `calculateMovieProgress` — `GetProgressUseCase` reads the movie's status
 * directly off its `TrackedItem` row.
 *
 * Expected contract for the (not-yet-written) production module
 * (apps/api/src/tracking/domain/progress-policy.ts):
 *
 *   interface ShowProgressInput { watchedEpisodes: number; totalEpisodes: number }
 *   interface ShowProgressResult { watchedEpisodes: number; totalEpisodes: number; percent: number }
 *
 *   function calculateShowProgress(input: ShowProgressInput): ShowProgressResult;
 *
 * Rules:
 *   - percent = round((watchedEpisodes / totalEpisodes) * 100, 2 decimals).
 *   - totalEpisodes === 0 must NEVER divide by zero: percent is exactly 0
 *     (a show with no cached episodes yet — e.g. right after being added,
 *     before episode sync completes — reads as 0%, not NaN/Infinity).
 *   - percent is always clamped to [0, 100] even if watchedEpisodes somehow
 *     exceeds totalEpisodes (defensive; should not happen in practice since
 *     EpisodeWatch rows are always scoped to real episodes of the show).
 * ============================================================================
 */

describe('calculateShowProgress', () => {
  it('should compute watched/total/percent for a partially-watched show', () => {
    const result = calculateShowProgress({ watchedEpisodes: 4, totalEpisodes: 73 });

    expect(result).toEqual({ watchedEpisodes: 4, totalEpisodes: 73, percent: 5.48 });
  });

  it('should return percent 0 when nothing has been watched yet', () => {
    const result = calculateShowProgress({ watchedEpisodes: 0, totalEpisodes: 10 });

    expect(result.percent).toBe(0);
  });

  it('should return percent 100 when every episode has been watched', () => {
    const result = calculateShowProgress({ watchedEpisodes: 10, totalEpisodes: 10 });

    expect(result.percent).toBe(100);
  });

  it('should return percent 0 (never NaN/Infinity) when totalEpisodes is 0', () => {
    const result = calculateShowProgress({ watchedEpisodes: 0, totalEpisodes: 0 });

    expect(result).toEqual({ watchedEpisodes: 0, totalEpisodes: 0, percent: 0 });
    expect(Number.isFinite(result.percent)).toBe(true);
  });

  it('should round percent to 2 decimal places', () => {
    const result = calculateShowProgress({ watchedEpisodes: 1, totalEpisodes: 3 });

    expect(result.percent).toBe(33.33);
  });

  it('should clamp percent to 100 even if watchedEpisodes somehow exceeds totalEpisodes (defensive)', () => {
    const result = calculateShowProgress({ watchedEpisodes: 15, totalEpisodes: 10 });

    expect(result.percent).toBe(100);
  });

  it('should pass watchedEpisodes and totalEpisodes through unchanged', () => {
    const result = calculateShowProgress({ watchedEpisodes: 4, totalEpisodes: 73 });

    expect(result.watchedEpisodes).toBe(4);
    expect(result.totalEpisodes).toBe(73);
  });
});

import { describe, expect, it } from '@jest/globals';

import { TrackStatus } from '@bingelog/shared';

import { deriveEffectiveStatus } from './derive-effective-status.policy.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure domain policy — no I/O, no Prisma, no NestJS DI (same shape as
 * progress-policy.ts / next-episode-policy.ts). Backs `ListLibraryUseCase`'s
 * per-row `effectiveStatus` computation (see list-library.use-case.spec.ts)
 * and, through it, the `GET /api/v1/tracking/library` wire field
 * `LibraryItem.effectiveStatus` (packages/shared tracking.contract.ts).
 *
 * WHY THIS EXISTS
 * ---------------
 * The persisted `TrackedItem.status` column is the user's EXPLICIT intent and
 * is never rewritten by a read. But the library UI wants a DERIVED "Terminé"
 * (COMPLETED) badge for a show the user set to WATCHING once every KNOWN
 * episode has been watched — and, crucially, when a later TMDB resync GROWS
 * the show's episode count, that same show must fall BACK to "En cours"
 * (WATCHING) on the next read, WITHOUT any write ever touching
 * `tracked_items.status`. This policy is that pure, read-time derivation.
 *
 * Expected contract for the (not-yet-written) production module
 * (apps/api/src/tracking/domain/derive-effective-status.policy.ts):
 *
 *   interface DeriveEffectiveStatusInput {
 *     status: TrackStatus;              // the persisted, explicit user intent
 *     mediaType: 'show' | 'movie';
 *     watchedEpisodes: number;
 *     totalEpisodes: number;
 *   }
 *
 *   function deriveEffectiveStatus(input: DeriveEffectiveStatusInput): TrackStatus;
 *
 * RULES (exhaustive truth table below):
 *   - isFullyWatched := mediaType === 'show'
 *                       && totalEpisodes > 0
 *                       && watchedEpisodes >= totalEpisodes
 *   - The policy ONLY ever derives the WATCHING <-> COMPLETED pair; it never
 *     produces PLANNED / PAUSED / DROPPED, and never overrides them either:
 *       * WATCHING  + isFullyWatched      -> COMPLETED   (AC1)
 *       * COMPLETED + NOT isFullyWatched  -> WATCHING    (AC2/AC3 — "repasse en cours"
 *                                                        after a resync grew the total)
 *       * PLANNED / PAUSED / DROPPED      -> returned UNCHANGED, even at 100%  (AC4/5/6)
 *   - A movie ALWAYS returns `status` unchanged — movies have no episode
 *     concept (AC9).
 *   - totalEpisodes === 0 (episode count unknown, e.g. right after add /
 *     before sync) NEVER derives COMPLETED: it returns `status` verbatim
 *     (AC7). So WATCHING + unknown total stays WATCHING.
 *   - Partial progress (watchedEpisodes < totalEpisodes) on a WATCHING show
 *     stays WATCHING (AC8).
 *
 * The derivation is a pure function of the four inputs — same inputs always
 * yield the same output, no clock, no I/O.
 * ============================================================================
 */

interface DeriveEffectiveStatusInput {
  status: TrackStatus;
  mediaType: 'show' | 'movie';
  watchedEpisodes: number;
  totalEpisodes: number;
}

function showInput(overrides: Partial<DeriveEffectiveStatusInput> = {}): DeriveEffectiveStatusInput {
  return {
    status: TrackStatus.WATCHING,
    mediaType: 'show',
    watchedEpisodes: 24,
    totalEpisodes: 24,
    ...overrides,
  };
}

function movieInput(overrides: Partial<DeriveEffectiveStatusInput> = {}): DeriveEffectiveStatusInput {
  return {
    status: TrackStatus.COMPLETED,
    mediaType: 'movie',
    watchedEpisodes: 0,
    totalEpisodes: 0,
    ...overrides,
  };
}

describe('deriveEffectiveStatus', () => {
  // AC1 — WATCHING show, every known episode watched -> derived COMPLETED.
  it('derives COMPLETED for a WATCHING show whose every known episode is watched (watched === total)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 24, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.COMPLETED);
  });

  it('derives COMPLETED for a WATCHING show even when watchedEpisodes exceeds totalEpisodes (defensive >=)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 25, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.COMPLETED);
  });

  // AC2/AC3 — the CORE "repasse en cours": COMPLETED show that is no longer
  // fully watched (a resync grew the total) falls back to WATCHING.
  it('derives WATCHING for a COMPLETED show that is no longer fully watched (total grew after a resync)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.COMPLETED, watchedEpisodes: 24, totalEpisodes: 34 }),
    );

    expect(result).toBe(TrackStatus.WATCHING);
  });

  it('keeps a COMPLETED show COMPLETED while it is still fully watched', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.COMPLETED, watchedEpisodes: 24, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.COMPLETED);
  });

  // AC8 — partial progress on a WATCHING show stays WATCHING.
  it('keeps a partially-watched WATCHING show WATCHING (watched < total)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 4, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.WATCHING);
  });

  it('keeps a WATCHING show WATCHING when nothing has been watched yet', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 0, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.WATCHING);
  });

  // AC4/AC5/AC6 — PLANNED / PAUSED / DROPPED are the user's explicit intent
  // and are NEVER auto-derived to COMPLETED, even at 100% watched.
  it.each([TrackStatus.PLANNED, TrackStatus.PAUSED, TrackStatus.DROPPED])(
    'leaves a fully-watched %s show unchanged (only WATCHING is ever promoted to COMPLETED)',
    (status) => {
      const result = deriveEffectiveStatus(showInput({ status, watchedEpisodes: 24, totalEpisodes: 24 }));

      expect(result).toBe(status);
    },
  );

  it.each([TrackStatus.PLANNED, TrackStatus.PAUSED, TrackStatus.DROPPED])(
    'leaves a partially-watched %s show unchanged',
    (status) => {
      const result = deriveEffectiveStatus(showInput({ status, watchedEpisodes: 4, totalEpisodes: 24 }));

      expect(result).toBe(status);
    },
  );

  // AC7 — unknown total (0) never derives COMPLETED, returns status verbatim.
  it('never derives COMPLETED when totalEpisodes is 0 (episode count unknown) — returns status verbatim', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 0, totalEpisodes: 0 }),
    );

    expect(result).toBe(TrackStatus.WATCHING);
  });

  it('leaves a COMPLETED show with an unknown total (0) unchanged (0 total is not "no longer fully watched")', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.COMPLETED, watchedEpisodes: 0, totalEpisodes: 0 }),
    );

    expect(result).toBe(TrackStatus.COMPLETED);
  });

  // AC9 — movies always pass status through, regardless of the (ignored)
  // episode counters on the input.
  it.each([
    TrackStatus.PLANNED,
    TrackStatus.WATCHING,
    TrackStatus.PAUSED,
    TrackStatus.COMPLETED,
    TrackStatus.DROPPED,
  ])('always returns a movie\'s status (%s) unchanged, ignoring any episode counters', (status) => {
    const result = deriveEffectiveStatus(
      movieInput({ status, watchedEpisodes: 99, totalEpisodes: 99 }),
    );

    expect(result).toBe(status);
  });

  it('is a pure function: the same input always yields the same output', () => {
    const input = showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 24, totalEpisodes: 24 });

    expect(deriveEffectiveStatus(input)).toBe(deriveEffectiveStatus(input));
  });
});

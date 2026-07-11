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
 * WHAT CHANGED IN THIS RED PASS (library overhaul v2 — sub-slice L1)
 * ------------------------------------------------------------------
 * The PUBLIC INTERFACE IS UNCHANGED — same signature, same fields:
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
 * Only the BODY is rewritten. The old rule derived ONLY the WATCHING <->
 * COMPLETED pair and passed PLANNED through untouched. The NEW rule is
 * "progress-driven, 3 buckets": for a show with a KNOWN total, the persisted
 * PLANNED / WATCHING / COMPLETED intent is fully re-derived from progress, so
 * some cases the old spec asserted now CHANGE — this is intentional:
 *
 *   - show WATCHING vu=0  total=24  was WATCHING   -> now PLANNED    (CHANGED)
 *   - show PLANNED  vu=5  total=24  was PLANNED    -> now WATCHING   (CHANGED)
 *   - show PLANNED  vu=24 total=24  was PLANNED    -> now COMPLETED  (CHANGED)
 *   - show COMPLETED vu=0 total=24  was WATCHING   -> now PLANNED    (CHANGED)
 *
 * NEW RULE (exhaustive truth table below), evaluated top-to-bottom:
 *
 *   1. mediaType === 'movie'              -> status  (verbatim; movies have no
 *                                                     episode concept)
 *   2. totalEpisodes === 0               -> status  (verbatim; total unknown, e.g.
 *                                                     right after add / before the
 *                                                     first sync — "unknown", NOT
 *                                                     "nothing watched" — so NEVER
 *                                                     forced to PLANNED)
 *   3. status ∈ { PAUSED, DROPPED }      -> status  (verbatim; an explicit pause /
 *                                                     abandon is the user's choice
 *                                                     and is NEVER progress-derived,
 *                                                     even at 0% or 100%)
 *   // otherwise (status ∈ {PLANNED,WATCHING,COMPLETED} AND totalEpisodes > 0):
 *   4. watchedEpisodes === 0             -> PLANNED    ("À voir")
 *   5. watchedEpisodes >= totalEpisodes  -> COMPLETED  ("Terminé"; defensive >=)
 *   6. otherwise                         -> WATCHING   ("En cours")
 *
 * The derivation is a PURE function of the four inputs — same inputs always
 * yield the same output, no clock, no I/O.
 *
 * NOTE — SQL parity (sub-slice L3): this exact CASE ladder will ALSO be
 * expressed in SQL in the library repository (a `CASE ... END` computing the
 * effective status directly in the query so the status filter / sort operate
 * on the derived value without loading every row). This TS policy stays the
 * single source of truth for the rule; an e2e cross-check
 * (apps/api/test/tracking-http.e2e-spec.ts) will assert SQL ≡ policy on a
 * shared fixture matrix so the two encodings can never silently diverge.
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
    watchedEpisodes: 12,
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

describe('deriveEffectiveStatus (progress-driven, 3 buckets)', () => {
  // -------------------------------------------------------------------------
  // Bucket boundaries for a KNOWN show (totalEpisodes > 0), across the three
  // progress-derivable persisted statuses PLANNED / WATCHING / COMPLETED.
  //
  // The whole point of the rewrite: for these statuses, the effective status
  // is a pure function of PROGRESS, NOT of the persisted status. So every
  // (status, watched, total) row with the same progress bucket resolves to the
  // same effective status regardless of which of the three it started as.
  // -------------------------------------------------------------------------

  // watched === 0  -> PLANNED ("À voir")
  it('derives PLANNED for a WATCHING show with nothing watched yet (CHANGED: was WATCHING under the old rule)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 0, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.PLANNED);
  });

  it('keeps a PLANNED show with nothing watched as PLANNED', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.PLANNED, watchedEpisodes: 0, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.PLANNED);
  });

  it('derives PLANNED for a COMPLETED show with nothing watched (CHANGED: was WATCHING under the old rule)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.COMPLETED, watchedEpisodes: 0, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.PLANNED);
  });

  // 0 < watched < total  -> WATCHING ("En cours")
  it('keeps a partially-watched WATCHING show WATCHING (watched between 0 and total)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 4, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.WATCHING);
  });

  it('derives WATCHING for a PLANNED show that has some progress (CHANGED: was PLANNED passthrough under the old rule)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.PLANNED, watchedEpisodes: 5, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.WATCHING);
  });

  it('derives WATCHING for a COMPLETED show whose total grew past the watched count after a resync ("repasse en cours")', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.COMPLETED, watchedEpisodes: 24, totalEpisodes: 34 }),
    );

    expect(result).toBe(TrackStatus.WATCHING);
  });

  // watched >= total  -> COMPLETED ("Terminé")
  it('derives COMPLETED for a WATCHING show whose every known episode is watched (watched === total)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 24, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.COMPLETED);
  });

  it('derives COMPLETED for a PLANNED show that is already fully watched (CHANGED: was PLANNED passthrough under the old rule)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.PLANNED, watchedEpisodes: 24, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.COMPLETED);
  });

  it('keeps a fully-watched COMPLETED show COMPLETED', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.COMPLETED, watchedEpisodes: 24, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.COMPLETED);
  });

  it('derives COMPLETED defensively when watchedEpisodes exceeds totalEpisodes (>= boundary)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 25, totalEpisodes: 24 }),
    );

    expect(result).toBe(TrackStatus.COMPLETED);
  });

  // -------------------------------------------------------------------------
  // PAUSED / DROPPED — explicit user choices, NEVER progress-derived, at any
  // progress level (0%, partial, or 100%), as long as it stays a show. These
  // are the statuses excluded from the 3-bucket derivation.
  // -------------------------------------------------------------------------
  it.each([TrackStatus.PAUSED, TrackStatus.DROPPED])(
    'leaves a fully-watched %s show unchanged (explicit choice, never derived to COMPLETED)',
    (status) => {
      const result = deriveEffectiveStatus(showInput({ status, watchedEpisodes: 24, totalEpisodes: 24 }));

      expect(result).toBe(status);
    },
  );

  it.each([TrackStatus.PAUSED, TrackStatus.DROPPED])(
    'leaves a partially-watched %s show unchanged (explicit choice, never derived to WATCHING)',
    (status) => {
      const result = deriveEffectiveStatus(showInput({ status, watchedEpisodes: 4, totalEpisodes: 24 }));

      expect(result).toBe(status);
    },
  );

  it.each([TrackStatus.PAUSED, TrackStatus.DROPPED])(
    'leaves a %s show with nothing watched unchanged (explicit choice, never derived to PLANNED)',
    (status) => {
      const result = deriveEffectiveStatus(showInput({ status, watchedEpisodes: 0, totalEpisodes: 24 }));

      expect(result).toBe(status);
    },
  );

  // -------------------------------------------------------------------------
  // Unknown total (totalEpisodes === 0): the show's episode count is not yet
  // known (e.g. right after add / before the first sync). Total 0 is "unknown"
  // — NOT "nothing watched" — so the row is NEVER forced to PLANNED; the
  // persisted status passes through verbatim for EVERY status, including the
  // three that would otherwise be bucketed.
  // -------------------------------------------------------------------------
  it.each([
    TrackStatus.PLANNED,
    TrackStatus.WATCHING,
    TrackStatus.PAUSED,
    TrackStatus.COMPLETED,
    TrackStatus.DROPPED,
  ])('returns a show\'s status (%s) verbatim when totalEpisodes is 0 (total unknown, never forced to PLANNED)', (status) => {
    const result = deriveEffectiveStatus(showInput({ status, watchedEpisodes: 0, totalEpisodes: 0 }));

    expect(result).toBe(status);
  });

  it('leaves a WATCHING show with an unknown total (0) as WATCHING (not forced to PLANNED despite 0 watched)', () => {
    const result = deriveEffectiveStatus(
      showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 0, totalEpisodes: 0 }),
    );

    expect(result).toBe(TrackStatus.WATCHING);
  });

  // -------------------------------------------------------------------------
  // Movies — no episode concept at all: status is ALWAYS returned verbatim,
  // whatever the (ignored) episode counters carry.
  // -------------------------------------------------------------------------
  it.each([
    TrackStatus.PLANNED,
    TrackStatus.WATCHING,
    TrackStatus.PAUSED,
    TrackStatus.COMPLETED,
    TrackStatus.DROPPED,
  ])('always returns a movie\'s status (%s) verbatim, ignoring any episode counters', (status) => {
    const result = deriveEffectiveStatus(movieInput({ status, watchedEpisodes: 99, totalEpisodes: 99 }));

    expect(result).toBe(status);
  });

  // -------------------------------------------------------------------------
  // Purity — the derivation is a pure function of its four inputs.
  // -------------------------------------------------------------------------
  it('is a pure function: the same input always yields the same output', () => {
    const input = showInput({ status: TrackStatus.WATCHING, watchedEpisodes: 24, totalEpisodes: 24 });

    expect(deriveEffectiveStatus(input)).toBe(deriveEffectiveStatus(input));
  });

  it('does not mutate its input argument', () => {
    const input = showInput({ status: TrackStatus.COMPLETED, watchedEpisodes: 24, totalEpisodes: 34 });
    const snapshot = { ...input };

    deriveEffectiveStatus(input);

    expect(input).toEqual(snapshot);
  });
});

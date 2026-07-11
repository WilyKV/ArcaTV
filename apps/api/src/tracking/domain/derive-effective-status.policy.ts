import { TrackStatus } from '@bingelog/shared';

/**
 * Pure domain policy — no I/O, no Prisma, no NestJS DI (same shape as
 * progress-policy.ts / next-episode-policy.ts). Backs `ListLibraryUseCase`'s
 * per-row `effectiveStatus` computation and, through it, the
 * `GET /api/v1/tracking/library` wire field `LibraryItem.effectiveStatus`.
 *
 * The persisted `TrackedItem.status` column is the user's EXPLICIT intent and
 * is NEVER rewritten by a read. This policy re-derives, at read time only, the
 * effective status of a show from its watch PROGRESS — "progress-driven, 3
 * buckets" (library overhaul v2, L1): for a show with a KNOWN episode count,
 * the persisted PLANNED / WATCHING / COMPLETED intent is fully re-computed from
 * how much has been watched, so the same progress always yields the same badge
 * regardless of which of the three it started as. No write ever touches
 * `tracked_items.status`.
 *
 * Rule, evaluated top-to-bottom:
 *
 *   1. mediaType === 'movie'             -> status  (verbatim; movies have no
 *                                                    episode concept)
 *   2. totalEpisodes === 0               -> status  (verbatim; total unknown,
 *                                                    e.g. right after add /
 *                                                    before the first sync —
 *                                                    "unknown", NOT "nothing
 *                                                    watched" — so NEVER forced
 *                                                    to PLANNED)
 *   3. status ∈ { PAUSED, DROPPED }      -> status  (verbatim; an explicit pause
 *                                                    / abandon is the user's
 *                                                    choice and is NEVER
 *                                                    progress-derived, at 0% or
 *                                                    100%)
 *   // otherwise (status ∈ {PLANNED,WATCHING,COMPLETED} AND totalEpisodes > 0):
 *   4. watchedEpisodes === 0             -> PLANNED    ("À voir")
 *   5. watchedEpisodes >= totalEpisodes  -> COMPLETED  ("Terminé"; defensive >=)
 *   6. otherwise                         -> WATCHING   ("En cours")
 *
 * Pure function of the four inputs — same inputs always yield the same output,
 * no clock, no I/O, no mutation of the argument.
 *
 * SQL parity (L3): this exact CASE ladder will ALSO be expressed in SQL in the
 * library repository (a `CASE ... END` computing the effective status directly
 * in the query so the status filter / sort operate on the derived value
 * without loading every row). This TS policy stays the single source of truth;
 * an e2e cross-check asserts SQL ≡ policy on a shared fixture matrix so the two
 * encodings can never silently diverge.
 */
export interface DeriveEffectiveStatusInput {
  /** The persisted, explicit user intent — passed through untouched by callers. */
  status: TrackStatus;
  mediaType: 'show' | 'movie';
  watchedEpisodes: number;
  totalEpisodes: number;
}

export function deriveEffectiveStatus(input: DeriveEffectiveStatusInput): TrackStatus {
  if (input.mediaType === 'movie') {
    return input.status;
  }
  if (input.totalEpisodes === 0) {
    return input.status;
  }
  if (input.status === TrackStatus.PAUSED || input.status === TrackStatus.DROPPED) {
    return input.status;
  }
  if (input.watchedEpisodes === 0) {
    return TrackStatus.PLANNED;
  }
  if (input.watchedEpisodes >= input.totalEpisodes) {
    return TrackStatus.COMPLETED;
  }
  return TrackStatus.WATCHING;
}

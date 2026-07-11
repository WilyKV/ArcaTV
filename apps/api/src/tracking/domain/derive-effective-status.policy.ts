import { TrackStatus } from '@bingelog/shared';

/**
 * Pure domain policy — no I/O, no Prisma, no NestJS DI (same shape as
 * progress-policy.ts / next-episode-policy.ts). Backs `ListLibraryUseCase`'s
 * per-row `effectiveStatus` computation and, through it, the
 * `GET /api/v1/tracking/library` wire field `LibraryItem.effectiveStatus`.
 *
 * The persisted `TrackedItem.status` column is the user's EXPLICIT intent and
 * is NEVER rewritten by a read. This policy derives, at read time only, a
 * "Terminé" (COMPLETED) badge for a show the user left WATCHING once every
 * KNOWN episode is watched — and, symmetrically, flips a COMPLETED show back to
 * WATCHING ("repasse en cours") when a later TMDB resync GROWS the show's
 * episode count, all WITHOUT any write ever touching `tracked_items.status`.
 *
 * Product decision assumed for v1 (documented so it can be revisited): every
 * KNOWN episode counts toward "fully watched" (specials / not-yet-aired
 * included), consistent with the progress % bar; only the WATCHING <-> COMPLETED
 * pair is ever derived, PLANNED / PAUSED / DROPPED and movies pass through
 * unchanged, and the library status filter keeps operating on the persisted
 * status, not this derived one.
 */
export interface DeriveEffectiveStatusInput {
  /** The persisted, explicit user intent — passed through untouched by callers. */
  status: TrackStatus;
  mediaType: 'show' | 'movie';
  watchedEpisodes: number;
  totalEpisodes: number;
}

export function deriveEffectiveStatus(input: DeriveEffectiveStatusInput): TrackStatus {
  // Only a show with a KNOWN episode count (totalEpisodes > 0) can be derived.
  // A movie, or a show whose total is still unknown (0, e.g. right after add /
  // before the first sync), always passes `status` through untouched — total 0
  // is "unknown", never "no longer fully watched" (AC7/AC9).
  const isKnownShow = input.mediaType === 'show' && input.totalEpisodes > 0;
  const isFullyWatched = isKnownShow && input.watchedEpisodes >= input.totalEpisodes;

  if (input.status === TrackStatus.WATCHING && isFullyWatched) {
    return TrackStatus.COMPLETED;
  }
  if (input.status === TrackStatus.COMPLETED && isKnownShow && !isFullyWatched) {
    return TrackStatus.WATCHING;
  }
  return input.status;
}

import type { TrackStatus } from '@bingelog/shared';

import { UnknownTvTimeFollowStatusError } from './errors.js';

/**
 * Maps a raw TV Time follow-status string (as produced by
 * `resolveFollowStatus` in `domain/parsing/tracking-v2.parser.ts`) to the
 * internal `TrackStatus` enum. Typed as a plain `string`, not the narrower
 * literal union, because the value may be round-tripped through
 * `ImportRecord.rawPayload` (a Prisma `Json` column) on a resumed/reprocessed
 * import job, at which point the compiler can no longer prove it is one of
 * the three known literals — so this function defends itself at runtime.
 *
 * Throws `UnknownTvTimeFollowStatusError` for anything outside the known
 * three values (including different casing) rather than silently
 * defaulting: see this file's spec for the full rationale.
 */
export function mapTvTimeStatusToTrackStatus(tvTimeStatus: string): TrackStatus {
  switch (tvTimeStatus) {
    case 'following':
      return 'WATCHING';
    case 'for-later':
      return 'PLANNED';
    case 'archived':
      return 'PAUSED';
    default:
      throw new UnknownTvTimeFollowStatusError();
  }
}

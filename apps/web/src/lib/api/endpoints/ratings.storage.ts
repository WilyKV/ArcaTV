/**
 * Ratings storage facade — Strategy switch between the cloud ratings API and
 * the local-first store, mirroring favorites.storage / tracking.storage. The
 * ratings hooks import from here; the active strategy comes from
 * storageModeStore (set by AuthContext from me.cloudEnabled).
 */
import type { RatingResponse } from '@arcatv/shared';

import { storageModeStore } from '../../storage/storage-mode.js';
import {
  countLocalRatings,
  deleteLocalRating,
  getLocalRatingByTarget,
  upsertLocalRating,
} from '../../storage/local/ratings-local-store.js';
import {
  deleteRating as deleteCloudRating,
  getRatingByTarget as getCloudRatingByTarget,
  upsertRating as upsertCloudRating,
  type RatingTargetInput,
  type UpsertRatingInput,
} from './ratings.api.js';

export type { RatingTargetInput, UpsertRatingInput } from './ratings.api.js';

const ANONYMOUS_USER_ID = 'anonymous';

function isLocal(): boolean {
  return storageModeStore.get().mode === 'local';
}

function currentUserId(): string {
  return storageModeStore.get().userId ?? ANONYMOUS_USER_ID;
}

export function getRatingByTarget(target: RatingTargetInput): Promise<RatingResponse> {
  return isLocal() ? getLocalRatingByTarget(currentUserId(), target) : getCloudRatingByTarget(target);
}

export function upsertRating(input: UpsertRatingInput): Promise<RatingResponse> {
  return isLocal() ? upsertLocalRating(currentUserId(), input) : upsertCloudRating(input);
}

export function deleteRating(ratingId: string): Promise<void> {
  return isLocal() ? deleteLocalRating(currentUserId(), ratingId) : deleteCloudRating(ratingId);
}

/**
 * Count of the caller's ratings, for gamification XP/badges. Local mode counts
 * the on-device store; cloud mode returns null (no cheap aggregate count
 * endpoint yet — the caller treats null as "unknown / 0").
 */
export function getRatingsCount(): Promise<number | null> {
  return isLocal() ? Promise.resolve(countLocalRatings(currentUserId())) : Promise.resolve(null);
}

import { RatingNotFoundError } from '../domain/errors.js';

/**
 * Ownership guard mirroring apps/api/src/tracking/application/
 * assert-owned-tracked-item.ts: anti-enumeration (OWASP A01) — "doesn't
 * exist" and "belongs to someone else" both throw the exact same
 * `RatingNotFoundError` (404, never a distinct 403).
 *
 * Declared as a TypeScript assertion function (`asserts record is T`) so
 * call sites narrow `record` from `T | null` to `T` after the call.
 */
export function assertOwnedRating<T extends { userId: string }>(
  record: T | null,
  userId: string,
): asserts record is T {
  if (record === null || record.userId !== userId) {
    throw new RatingNotFoundError();
  }
}

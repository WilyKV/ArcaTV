import { ListNotFoundError } from '../domain/errors.js';

/**
 * Mirrors apps/api/src/tracking/application/assert-owned-tracked-item.ts /
 * apps/api/src/favorites/application/assert-owned-favorite.ts exactly.
 *
 * Anti-enumeration (OWASP A01): "doesn't exist" and "belongs to someone
 * else" both throw the exact same `ListNotFoundError` (404, never a
 * distinct 403).
 */
export function assertOwnedList<T extends { userId: string }>(
  record: T | null,
  userId: string,
): asserts record is T {
  if (record === null || record.userId !== userId) {
    throw new ListNotFoundError();
  }
}

import { FavoriteNotFoundError } from '../domain/errors.js';

/**
 * Mirrors apps/api/src/tracking/application/assert-owned-tracked-item.ts —
 * each personal-data module gets its OWN copy of this helper (not a shared
 * cross-module one), each throwing its own module's `NotFoundError`.
 *
 * Anti-enumeration (OWASP A01): "doesn't exist" and "belongs to someone
 * else" both throw the exact same `FavoriteNotFoundError` (404, never a
 * distinct 403).
 *
 * Declared as a TypeScript assertion function (`asserts record is T`) so
 * call sites narrow `T | null` to `T` after the call, with no cast and no
 * returned value to thread through.
 */
export function assertOwnedFavorite<T extends { userId: string }>(
  record: T | null,
  userId: string,
): asserts record is T {
  if (record === null || record.userId !== userId) {
    throw new FavoriteNotFoundError();
  }
}

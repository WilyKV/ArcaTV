import { TrackedItemNotFoundError } from '../domain/errors.js';

/**
 * review point 6: factors out the ownership guard repeated verbatim across
 * ~6 use-cases (GetProgressUseCase, GetNextEpisodeUseCase,
 * MarkSeasonWatchedUseCase, MarkUpToEpisodeUseCase, DeleteTrackedItemUseCase,
 * UpdateTrackedItemStatusUseCase) right after their own
 * `trackedItemReader.findById(...)` call:
 *
 *   if (record === null || record.userId !== input.userId) {
 *     throw new TrackedItemNotFoundError();
 *   }
 *
 * Anti-enumeration (OWASP A01): "doesn't exist" and "belongs to someone
 * else" both throw the exact same `TrackedItemNotFoundError` (404, never a
 * distinct 403) — this helper is the single place that rule lives, instead
 * of being re-typed identically in every use-case.
 *
 * Declared as a TypeScript assertion function (`asserts record is T`) so
 * call sites keep the SAME post-guard narrowing they had with the inline
 * `if`: after `assertOwnedTrackedItem(record, input.userId)`, `record` is
 * narrowed from `T | null` to `T` for the rest of the caller's scope, with
 * no cast and no returned value to thread through.
 */
export function assertOwnedTrackedItem<T extends { userId: string }>(
  record: T | null,
  userId: string,
): asserts record is T {
  if (record === null || record.userId !== userId) {
    throw new TrackedItemNotFoundError();
  }
}

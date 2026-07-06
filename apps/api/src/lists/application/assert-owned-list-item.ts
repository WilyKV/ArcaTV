import { ListItemNotFoundError } from '../domain/errors.js';

/**
 * Guards the "CROSSED" BOLA case explicitly called out in this module's
 * design (ADR-0009): `/lists/:listId/items/:itemId` must answer 404 not
 * just when `:itemId` doesn't exist at all, but ALSO when it exists and
 * belongs to a DIFFERENT list — INCLUDING a different list owned by the very
 * same caller.
 *
 * By the time this guard runs, the LIST itself has already been confirmed to
 * belong to the caller via `assertOwnedList` — so this guard only needs to
 * compare the item's `listId` against the URL's `listId`, it does NOT take a
 * `userId` parameter at all.
 */
export function assertOwnedListItem<T extends { listId: string }>(
  record: T | null,
  listId: string,
): asserts record is T {
  if (record === null || record.listId !== listId) {
    throw new ListItemNotFoundError();
  }
}

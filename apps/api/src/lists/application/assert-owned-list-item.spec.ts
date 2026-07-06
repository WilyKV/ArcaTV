import { describe, expect, it } from '@jest/globals';

import { ListItemNotFoundError } from '../domain/errors.js';
import { assertOwnedListItem } from './assert-owned-list-item.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Guards the "CROSSED" BOLA case explicitly called out in this module's
 * design (ADR-0009 §"Prochaines étapes: répliquer ce pattern pour lists"):
 * `/lists/:listId/items/:itemId` must answer 404 not just when `:itemId`
 * doesn't exist at all, but ALSO when it exists and belongs to a DIFFERENT
 * list — INCLUDING a different list owned by the very same caller
 * (list A and list B both belong to user X; X calls
 * `DELETE /lists/A/items/:itemIdOfB` -> 404, never a 200/204).
 *
 * By the time this guard runs, the LIST itself has already been confirmed to
 * belong to the caller via `assertOwnedList` — so this guard only needs to
 * compare the item's `listId` against the URL's `listId`, it does NOT take a
 * `userId` parameter at all.
 *
 * Expected contract:
 *
 *   function assertOwnedListItem<T extends { listId: string }>(
 *     record: T | null,
 *     listId: string,
 *   ): asserts record is T {
 *     if (record === null || record.listId !== listId) {
 *       throw new ListItemNotFoundError();
 *     }
 *   }
 * ============================================================================
 */

const LIST_A_ID = 'list-a';
const LIST_B_ID = 'list-b';

interface Owned {
  id: string;
  listId: string;
}

function record(overrides: Partial<Owned> = {}): Owned {
  return { id: 'item-1', listId: LIST_A_ID, ...overrides };
}

describe('assertOwnedListItem', () => {
  it('does not throw when the item exists and belongs to the given list', () => {
    expect(() => assertOwnedListItem(record(), LIST_A_ID)).not.toThrow();
  });

  it('throws ListItemNotFoundError when the item is null (never existed / already removed)', () => {
    expect(() => assertOwnedListItem(null, LIST_A_ID)).toThrow(ListItemNotFoundError);
  });

  it('throws ListItemNotFoundError when the item belongs to a DIFFERENT list (the crossed case, even if that other list is owned by the same caller)', () => {
    expect(() => assertOwnedListItem(record({ listId: LIST_B_ID }), LIST_A_ID)).toThrow(ListItemNotFoundError);
  });

  it('produces byte-for-byte identical errors for "never existed" and "belongs to a different list" (anti-enumeration)', () => {
    let notFoundMessage = '';
    let crossedListMessage = '';
    try {
      assertOwnedListItem(null, LIST_A_ID);
    } catch (error) {
      notFoundMessage = (error as Error).message;
    }
    try {
      assertOwnedListItem(record({ listId: LIST_B_ID }), LIST_A_ID);
    } catch (error) {
      crossedListMessage = (error as Error).message;
    }

    expect(notFoundMessage).toBe(crossedListMessage);
    expect(notFoundMessage.length).toBeGreaterThan(0);
  });
});

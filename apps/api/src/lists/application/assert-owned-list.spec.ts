import { describe, expect, it } from '@jest/globals';

import { ListNotFoundError } from '../domain/errors.js';
import { assertOwnedList } from './assert-owned-list.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Mirrors apps/api/src/tracking/application/assert-owned-tracked-item.ts /
 * apps/api/src/favorites/application/assert-owned-favorite.ts exactly.
 *
 * Expected contract:
 *
 *   function assertOwnedList<T extends { userId: string }>(
 *     record: T | null,
 *     userId: string,
 *   ): asserts record is T {
 *     if (record === null || record.userId !== userId) {
 *       throw new ListNotFoundError();
 *     }
 *   }
 * ============================================================================
 */

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';

interface Owned {
  id: string;
  userId: string;
}

function record(overrides: Partial<Owned> = {}): Owned {
  return { id: 'list-1', userId: OWNER_ID, ...overrides };
}

describe('assertOwnedList', () => {
  it('does not throw when the list exists and belongs to the caller', () => {
    expect(() => assertOwnedList(record(), OWNER_ID)).not.toThrow();
  });

  it('throws ListNotFoundError when the list is null', () => {
    expect(() => assertOwnedList(null, OWNER_ID)).toThrow(ListNotFoundError);
  });

  it('throws ListNotFoundError (never a distinct error) when the list belongs to a different user', () => {
    expect(() => assertOwnedList(record({ userId: OTHER_USER_ID }), OWNER_ID)).toThrow(ListNotFoundError);
  });

  it('produces byte-for-byte identical errors for "not found" and "belongs to someone else" (anti-enumeration)', () => {
    let notFoundMessage = '';
    let wrongOwnerMessage = '';
    try {
      assertOwnedList(null, OWNER_ID);
    } catch (error) {
      notFoundMessage = (error as Error).message;
    }
    try {
      assertOwnedList(record({ userId: OTHER_USER_ID }), OWNER_ID);
    } catch (error) {
      wrongOwnerMessage = (error as Error).message;
    }

    expect(notFoundMessage).toBe(wrongOwnerMessage);
    expect(notFoundMessage.length).toBeGreaterThan(0);
  });
});

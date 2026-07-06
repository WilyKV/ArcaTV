import { describe, expect, it } from '@jest/globals';

import { FavoriteNotFoundError } from '../domain/errors.js';
import { assertOwnedFavorite } from './assert-owned-favorite.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Mirrors apps/api/src/tracking/application/assert-owned-tracked-item.ts
 * exactly — each personal-data module gets its OWN copy of this helper (not
 * a shared cross-module one), each throwing its own module's `NotFoundError`.
 *
 * Expected contract:
 *
 *   function assertOwnedFavorite<T extends { userId: string }>(
 *     record: T | null,
 *     userId: string,
 *   ): asserts record is T {
 *     if (record === null || record.userId !== userId) {
 *       throw new FavoriteNotFoundError();
 *     }
 *   }
 *
 * Declared as a TypeScript assertion function so call sites narrow
 * `T | null` to `T` after the call, with no cast and no returned value to
 * thread through — same as `assertOwnedTrackedItem`.
 * ============================================================================
 */

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';

interface Owned {
  id: string;
  userId: string;
}

function record(overrides: Partial<Owned> = {}): Owned {
  return { id: 'favorite-1', userId: OWNER_ID, ...overrides };
}

describe('assertOwnedFavorite', () => {
  it('does not throw when the record exists and belongs to the caller', () => {
    expect(() => assertOwnedFavorite(record(), OWNER_ID)).not.toThrow();
  });

  it('throws FavoriteNotFoundError when the record is null', () => {
    expect(() => assertOwnedFavorite(null, OWNER_ID)).toThrow(FavoriteNotFoundError);
  });

  it('throws FavoriteNotFoundError (never a distinct error) when the record belongs to a different user', () => {
    expect(() => assertOwnedFavorite(record({ userId: OTHER_USER_ID }), OWNER_ID)).toThrow(
      FavoriteNotFoundError,
    );
  });

  it('produces byte-for-byte identical errors for "not found" and "belongs to someone else" (anti-enumeration)', () => {
    let notFoundMessage = '';
    let wrongOwnerMessage = '';
    try {
      assertOwnedFavorite(null, OWNER_ID);
    } catch (error) {
      notFoundMessage = (error as Error).message;
    }
    try {
      assertOwnedFavorite(record({ userId: OTHER_USER_ID }), OWNER_ID);
    } catch (error) {
      wrongOwnerMessage = (error as Error).message;
    }

    expect(notFoundMessage).toBe(wrongOwnerMessage);
    expect(notFoundMessage.length).toBeGreaterThan(0);
  });
});

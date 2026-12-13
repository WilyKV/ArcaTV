import { describe, expect, it } from '@jest/globals';

import { TrackedItemNotFoundError } from '../domain/errors.js';
import { assertOwnedTrackedItem } from './assert-owned-tracked-item.js';

/**
 * review point 6: unit contract for the ownership guard factored out of the
 * ~6 use-cases that used to re-type it inline (see the helper's own doc
 * comment). Pure function, no I/O — mirrors domain/next-episode-policy.spec.ts's
 * style for a small, dependency-free policy.
 */

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';

interface Owned {
  id: string;
  userId: string;
}

function record(overrides: Partial<Owned> = {}): Owned {
  return { id: 'tracked-item-1', userId: OWNER_ID, ...overrides };
}

describe('assertOwnedTrackedItem', () => {
  it('does not throw when the record exists and belongs to the caller', () => {
    expect(() => assertOwnedTrackedItem(record(), OWNER_ID)).not.toThrow();
  });

  it('throws TrackedItemNotFoundError when the record is null', () => {
    expect(() => assertOwnedTrackedItem(null, OWNER_ID)).toThrow(TrackedItemNotFoundError);
  });

  it('throws TrackedItemNotFoundError (never a distinct error) when the record belongs to a different user', () => {
    expect(() => assertOwnedTrackedItem(record({ userId: OTHER_USER_ID }), OWNER_ID)).toThrow(
      TrackedItemNotFoundError,
    );
  });

  it('produces byte-for-byte identical errors for "not found" and "belongs to someone else" (anti-enumeration)', () => {
    let notFoundMessage = '';
    let wrongOwnerMessage = '';
    try {
      assertOwnedTrackedItem(null, OWNER_ID);
    } catch (error) {
      notFoundMessage = (error as Error).message;
    }
    try {
      assertOwnedTrackedItem(record({ userId: OTHER_USER_ID }), OWNER_ID);
    } catch (error) {
      wrongOwnerMessage = (error as Error).message;
    }

    expect(notFoundMessage).toBe(wrongOwnerMessage);
    expect(notFoundMessage.length).toBeGreaterThan(0);
  });
});

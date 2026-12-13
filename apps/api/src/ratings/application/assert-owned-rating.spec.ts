import { describe, expect, it } from '@jest/globals';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * `apps/api/src/ratings/application/assert-owned-rating.ts` does not exist
 * yet — this whole file is RED until it is created. Mirrors
 * apps/api/src/tracking/application/assert-owned-tracked-item.ts /
 * favorites/application/assert-owned-favorite.ts / lists/application/
 * assert-owned-list.ts trait for trait: couche 4 ("Guard applicatif") of
 * ADR-0009's five-layer isolation model.
 *
 * Suggested contract (apps/api/src/ratings/application/assert-owned-rating.ts):
 *
 *   import { RatingNotFoundError } from '../domain/errors.js';
 *
 *   export function assertOwnedRating<T extends { userId: string }>(
 *     record: T | null,
 *     userId: string,
 *   ): asserts record is T {
 *     if (record === null || record.userId !== userId) {
 *       throw new RatingNotFoundError();
 *     }
 *   }
 *
 * Anti-enumeration (OWASP A01): "doesn't exist" and "belongs to someone
 * else" both throw the exact same `RatingNotFoundError` (404, never a
 * distinct 403) — this is the single place that rule lives for the ratings
 * module, called right after every `ratingRepository.findById(...)` in
 * get-rating.use-case.ts / delete-rating.use-case.ts.
 * ============================================================================
 */

import { RatingNotFoundError } from '../domain/errors.js';
import { assertOwnedRating } from './assert-owned-rating.js';

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';

interface Owned {
  id: string;
  userId: string;
}

function record(overrides: Partial<Owned> = {}): Owned {
  return { id: 'rating-1', userId: OWNER_ID, ...overrides };
}

describe('assertOwnedRating', () => {
  it('does not throw when the record exists and belongs to the caller', () => {
    expect(() => assertOwnedRating(record(), OWNER_ID)).not.toThrow();
  });

  it('narrows the record from T | null to T for the rest of the caller scope (TypeScript assertion function)', () => {
    const maybeRecord: Owned | null = record();

    assertOwnedRating(maybeRecord, OWNER_ID);

    // If this compiles and runs, `maybeRecord` was narrowed to non-null.
    expect(maybeRecord.id).toBe('rating-1');
  });

  it('throws RatingNotFoundError when the record is null', () => {
    expect(() => assertOwnedRating(null, OWNER_ID)).toThrow(RatingNotFoundError);
  });

  it('throws RatingNotFoundError (never a distinct error) when the record belongs to a different user', () => {
    expect(() => assertOwnedRating(record({ userId: OTHER_USER_ID }), OWNER_ID)).toThrow(RatingNotFoundError);
  });

  it('produces byte-for-byte identical errors for "not found" and "belongs to someone else" (anti-enumeration)', () => {
    let notFoundMessage = '';
    let wrongOwnerMessage = '';
    try {
      assertOwnedRating(null, OWNER_ID);
    } catch (error) {
      notFoundMessage = (error as Error).message;
    }
    try {
      assertOwnedRating(record({ userId: OTHER_USER_ID }), OWNER_ID);
    } catch (error) {
      wrongOwnerMessage = (error as Error).message;
    }

    expect(notFoundMessage).toBe(wrongOwnerMessage);
    expect(notFoundMessage.length).toBeGreaterThan(0);
  });
});

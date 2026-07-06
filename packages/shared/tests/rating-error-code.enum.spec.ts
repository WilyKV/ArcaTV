import { describe, expect, it } from 'vitest';

import { RatingErrorCode, ratingErrorCodeSchema } from '../src/enums/rating-error-code.enum.js';

describe('ratingErrorCodeSchema', () => {
  it.each(Object.values(RatingErrorCode))('accepts the "%s" member', (value) => {
    expect(ratingErrorCodeSchema.safeParse(value).success).toBe(true);
  });

  it('rejects a code that is not part of the ratings error contract', () => {
    expect(ratingErrorCodeSchema.safeParse('SOMETHING_ELSE').success).toBe(false);
  });

  it('rejects a lowercase variant of a valid code (case-sensitive)', () => {
    expect(ratingErrorCodeSchema.safeParse('rating_not_found').success).toBe(false);
  });

  it('exposes exactly the four documented members', () => {
    expect(Object.values(RatingErrorCode).sort()).toEqual(
      [
        'RATING_MEDIA_NOT_FOUND',
        'RATING_NOT_FOUND',
        'RATING_PROVIDER_UNAVAILABLE',
        'RATING_TARGET_NOT_FOUND',
      ].sort(),
    );
  });

  /**
   * Anti-enumeration (OWASP A01): there is deliberately NO "forbidden"/403
   * code in this enum. Accessing another user's Rating must always read as
   * RATING_NOT_FOUND (404), never a distinct code that would leak "this
   * exists, you're just not allowed to see it" — see
   * apps/api/test/ratings-isolation.e2e-spec.ts.
   */
  it('has no forbidden/unauthorized-style member (isolation is enforced via 404, never 403)', () => {
    const values = Object.values(RatingErrorCode) as string[];
    expect(values.some((value) => /FORBIDDEN|UNAUTHORIZED|ACCESS_DENIED/u.test(value))).toBe(false);
  });

  it('is distinct from RATING_MEDIA_NOT_FOUND vs RATING_TARGET_NOT_FOUND (media resolved vs. season/episode number missing)', () => {
    expect(RatingErrorCode.RATING_MEDIA_NOT_FOUND).not.toBe(RatingErrorCode.RATING_TARGET_NOT_FOUND);
  });
});

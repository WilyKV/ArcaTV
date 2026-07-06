import { describe, expect, it } from 'vitest';

import { TrackingErrorCode, trackingErrorCodeSchema } from '../src/enums/tracking-error-code.enum.js';

describe('trackingErrorCodeSchema', () => {
  it.each(Object.values(TrackingErrorCode))('accepts the "%s" member', (value) => {
    expect(trackingErrorCodeSchema.safeParse(value).success).toBe(true);
  });

  it('rejects a code that is not part of the tracking error contract', () => {
    expect(trackingErrorCodeSchema.safeParse('SOMETHING_ELSE').success).toBe(false);
  });

  it('rejects a lowercase variant of a valid code (case-sensitive)', () => {
    expect(trackingErrorCodeSchema.safeParse('tracked_item_not_found').success).toBe(false);
  });

  it('exposes exactly the four documented members', () => {
    expect(Object.values(TrackingErrorCode).sort()).toEqual(
      ['EPISODE_NOT_FOUND', 'MEDIA_NOT_FOUND', 'TMDB_UNAVAILABLE', 'TRACKED_ITEM_NOT_FOUND'].sort(),
    );
  });

  /**
   * Anti-enumeration (OWASP A01): there is deliberately NO "forbidden"/403
   * code in this enum. Accessing another user's TrackedItem/EpisodeWatch must
   * always read as TRACKED_ITEM_NOT_FOUND / EPISODE_NOT_FOUND (404), never a
   * distinct code that would leak "this exists, you're just not allowed to
   * see it" — see apps/api/test/tracking-isolation.e2e-spec.ts.
   */
  it('has no forbidden/unauthorized-style member (isolation is enforced via 404, never 403)', () => {
    const values = Object.values(TrackingErrorCode) as string[];
    expect(values.some((value) => /FORBIDDEN|UNAUTHORIZED|ACCESS_DENIED/u.test(value))).toBe(false);
  });
});

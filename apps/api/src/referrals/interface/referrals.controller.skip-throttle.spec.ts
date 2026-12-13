import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { ReferralsController } from './referrals.controller.js';

/**
 * Mirrors the ratings/comments skip-throttle completeness specs: the redeem
 * mutation reuses the shared `ratings-mutation` bucket, so it must skip every
 * OTHER named throttler.
 */
const THROTTLER_SKIP = 'THROTTLER:SKIP';

const ALL_THROTTLER_NAMES: string[] = Array.isArray(THROTTLER_CONFIG)
  ? THROTTLER_CONFIG.map((entry) => entry.name).filter((name): name is string => typeof name === 'string')
  : [];

function skippedThrottlerNames(handler: (...args: never[]) => unknown): string[] {
  const reflector = new Reflector();
  return ALL_THROTTLER_NAMES.filter(
    (name) => reflector.get<boolean | undefined>(THROTTLER_SKIP + name, handler) === true,
  );
}

describe('ReferralsController redeem — throttler isolation', () => {
  it('sanity: THROTTLER_CONFIG declares more than one named throttler', () => {
    expect(ALL_THROTTLER_NAMES.length).toBeGreaterThan(1);
  });

  it('redeem consumes ONLY the ratings-mutation bucket — every other named throttler is skipped', () => {
    const expectedSkipped = ALL_THROTTLER_NAMES.filter((name) => name !== 'ratings-mutation').sort();
    const actuallySkipped = skippedThrottlerNames(ReferralsController.prototype.redeem).sort();
    expect(actuallySkipped).toEqual(expectedSkipped);
  });
});

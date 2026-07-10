import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { ImportController } from './import.controller.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-b2 — throttler isolation)
 * ============================================================================
 * Same reflection-only pattern as
 * ../../tracking/interface/tracking.controller.skip-throttle.spec.ts /
 * ../../favorites/interface/favorites.controller.skip-throttle.spec.ts: a
 * bare `Reflector` reading the non-exported `@nestjs/throttler` v6.5.0
 * `'THROTTLER:SKIP'` metadata-key convention directly off the decorated
 * handler, no Nest bootstrap, no HTTP flood (a flood test cannot distinguish
 * "buggy" from "fixed" when every named throttler shares the same limit).
 *
 * Required production shape:
 *   1. `apps/api/src/common/throttler/throttler.config.ts`'s `THROTTLER_CONFIG`
 *      gains a new named bucket, e.g. `{ name: 'import-mutation', ttl: 60_000, limit: <N> }`.
 *   2. `ImportController.uploadImport` (the only mutation route on this
 *      controller — GET routes carry no `@UseGuards(ThrottlerGuard)` at all,
 *      matching TrackingController's `getProgress`/`getNextEpisode`/
 *      `listLibrary` convention) declares:
 *        @UseGuards(ThrottlerGuard)
 *        @Throttle({ 'import-mutation': { limit: <N>, ttl: 60_000 } })
 *        @SkipThrottle({ ...every other named throttler in THROTTLER_CONFIG: true })
 *      This spec deliberately does NOT hardcode which other bucket names
 *      must be skipped — it derives the full list from `THROTTLER_CONFIG`
 *      itself, so it stays correct as new buckets are added by future
 *      tranches (this is exactly the completeness check tracking's own
 *      sibling spec proves tracking itself currently FAILS — see that file's
 *      doc comment — so getting this right from T-b2's very first commit
 *      matters).
 * ============================================================================
 */

const THROTTLER_SKIP = 'THROTTLER:SKIP';
const OWN_THROTTLER_NAME = 'import-mutation';

const ALL_THROTTLER_NAMES: string[] = Array.isArray(THROTTLER_CONFIG)
  ? THROTTLER_CONFIG.map((entry) => entry.name).filter((name): name is string => typeof name === 'string')
  : [];

function skippedThrottlerNames(handler: (...args: never[]) => unknown): string[] {
  const reflector = new Reflector();
  return ALL_THROTTLER_NAMES.filter(
    (name) => reflector.get<boolean | undefined>(THROTTLER_SKIP + name, handler) === true,
  );
}

describe('ImportController.uploadImport — throttler isolation (SkipThrottle completeness)', () => {
  it('sanity: THROTTLER_CONFIG now declares an "import-mutation" bucket', () => {
    expect(ALL_THROTTLER_NAMES).toContain(OWN_THROTTLER_NAME);
  });

  it('sanity: THROTTLER_CONFIG declares more than one named throttler (otherwise this spec proves nothing)', () => {
    expect(ALL_THROTTLER_NAMES.length).toBeGreaterThan(1);
  });

  it('uploadImport consumes ONLY the "import-mutation" bucket — every OTHER named throttler in THROTTLER_CONFIG must be skipped', () => {
    const expectedSkipped = ALL_THROTTLER_NAMES.filter((name) => name !== OWN_THROTTLER_NAME).sort();

    const actuallySkipped = skippedThrottlerNames(ImportController.prototype.uploadImport).sort();

    expect(actuallySkipped).toEqual(expectedSkipped);
  });
});

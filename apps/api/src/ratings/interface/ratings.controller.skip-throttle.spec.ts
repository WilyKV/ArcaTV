import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { RatingsController } from './ratings.controller.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Mirrors apps/api/src/tracking/interface/tracking.controller.skip-throttle.spec.ts
 * / favorites.controller.skip-throttle.spec.ts / lists.controller.skip-throttle.spec.ts
 * EXACTLY: `@nestjs/throttler`'s `ThrottlerGuard.canActivate` meters every
 * NON-skipped named throttler independently, keyed by
 * controller+handler+throttler-name+ip. A mutation route that only declares
 * its OWN `@Throttle({ 'ratings-mutation': {...} })` without an EXHAUSTIVE
 * `@SkipThrottle({...})` covering every OTHER named throttler in
 * `THROTTLER_CONFIG` is silently ALSO metered against every one of those
 * unrelated buckets — harmless only by the accident that all mutation
 * budgets currently happen to be 120/60s; the moment any one of them is
 * tuned independently, this becomes a real premature-429 bug.
 *
 * ---------------------------------------------------------------------------
 * STEP 1 — add the shared `ratings-mutation` throttler entry
 * ---------------------------------------------------------------------------
 * apps/api/src/common/throttler/throttler.config.ts's `THROTTLER_CONFIG`
 * array does not have a `ratings-mutation` entry yet. Add:
 *
 *   { name: 'ratings-mutation', ttl: 60_000, limit: 120 }
 *
 * (same budget rationale as `tracking-mutation`/`favorites-mutation`/
 * `lists-mutation` — generous but non-zero, documented not load-tested).
 * `RatingsModule` must import `ThrottlerModule.forRoot(THROTTLER_CONFIG)`
 * pointing at this SAME shared constant (never a fresh options object) — see
 * throttler.config.ts's own doc comment for why identical-options-by-value is
 * what lets every module's `forRoot()` call collapse into one shared global
 * `ThrottlerModule` instance once composed under `AppModule`.
 *
 * ---------------------------------------------------------------------------
 * STEP 2 — guard the two ratings mutation handlers
 * ---------------------------------------------------------------------------
 * On BOTH `upsertRating` (POST /ratings) and `deleteRating`
 * (DELETE /ratings/:ratingId) in ratings.controller.ts:
 *
 *   @UseGuards(ThrottlerGuard)
 *   @Throttle({ 'ratings-mutation': { limit: 120, ttl: 60_000 } })
 *   @SkipThrottle({
 *     default: true,
 *     'catalog-search': true,
 *     'catalog-detail': true,
 *     'tracking-mutation': true,
 *     'favorites-mutation': true,
 *     'lists-mutation': true,
 *   })
 *
 * The three read routes (`getRating`, `getRatingByTarget`, `listRatings`)
 * carry NO `@UseGuards(ThrottlerGuard)` at all — same convention as
 * tracking's `getProgress`/`getNextEpisode`/`listLibrary`.
 *
 * ---------------------------------------------------------------------------
 * STEP 3 — CRITICAL: this is a TWO-WAY exhaustiveness requirement
 * ---------------------------------------------------------------------------
 * `ALL_THROTTLER_NAMES` below is computed dynamically FROM `THROTTLER_CONFIG`
 * at test-run time, not hardcoded. The moment `ratings-mutation` is added to
 * `THROTTLER_CONFIG` (step 1), the EXISTING skip-throttle completeness specs
 * for tracking/favorites/lists
 * (apps/api/src/tracking/interface/tracking.controller.skip-throttle.spec.ts,
 * .../favorites/interface/favorites.controller.skip-throttle.spec.ts,
 * .../lists/interface/lists.controller.skip-throttle.spec.ts) will start
 * REQUIRING `'ratings-mutation': true` in every one of THEIR mutation
 * handlers' own `@SkipThrottle({...})` too — those specs need NO code changes
 * to enforce this (they already compute their "expected skip set" the same
 * dynamic way), but they WILL go red until tracking.controller.ts /
 * favorites.controller.ts / lists.controller.ts are each updated to add
 * `'ratings-mutation': true` to their existing `@SkipThrottle({...})` calls.
 * This is the "skip-list doit être exhaustive" requirement from the task
 * brief — it is self-enforcing across modules via this dynamic mechanism, not
 * something requiring a NEW cross-module test.
 *
 * `catalog.controller.ts`'s own `'catalog-search'`/`'catalog-detail'` routes
 * have no equivalent automated completeness spec in this repo today — if it
 * carries `@Throttle`/`@SkipThrottle` decorators, add `'ratings-mutation': true`
 * to its skip lists by hand too (not verified by any existing or new test).
 * ============================================================================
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

describe('RatingsController mutation routes — throttler isolation (SkipThrottle completeness)', () => {
  it('sanity: THROTTLER_CONFIG declares a ratings-mutation throttler with limit 120 / ttl 60_000', () => {
    const entry = (THROTTLER_CONFIG as Array<{ name?: string; ttl?: number; limit?: number }>).find(
      (candidate) => candidate.name === 'ratings-mutation',
    );

    expect(entry).toEqual({ name: 'ratings-mutation', ttl: 60_000, limit: 120 });
  });

  it('sanity: THROTTLER_CONFIG declares more than one named throttler (otherwise this spec proves nothing)', () => {
    expect(ALL_THROTTLER_NAMES.length).toBeGreaterThan(1);
  });

  const ownThrottlerName = 'ratings-mutation';
  const routes: Array<{ description: string; handler: (...args: never[]) => unknown }> = [
    { description: 'upsertRating (POST /ratings)', handler: RatingsController.prototype.upsertRating },
    { description: 'deleteRating (DELETE /ratings/:ratingId)', handler: RatingsController.prototype.deleteRating },
  ];

  it.each(routes)(
    '$description consumes ONLY its own named throttler bucket — every OTHER named throttler in THROTTLER_CONFIG must be skipped',
    ({ handler }) => {
      const expectedSkipped = ALL_THROTTLER_NAMES.filter((name) => name !== ownThrottlerName).sort();

      const actuallySkipped = skippedThrottlerNames(handler).sort();

      expect(actuallySkipped).toEqual(expectedSkipped);
    },
  );
});

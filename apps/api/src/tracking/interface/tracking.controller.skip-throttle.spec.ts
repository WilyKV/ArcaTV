import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { TrackingController } from './tracking.controller.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (code review Mineur — throttler cross-talk)
 * ============================================================================
 * All 7 mutation handlers on `TrackingController` declare
 * `@Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })` but their
 * `@SkipThrottle({...})` only lists `default`, `catalog-search`,
 * `catalog-detail` — it OMITS BOTH `'favorites-mutation': true` AND
 * `'lists-mutation': true`.
 *
 * Same underlying mechanism documented in
 * ../../favorites/interface/favorites.controller.skip-throttle.spec.ts
 * (`ThrottlerGuard.canActivate` meters every NON-skipped named throttler
 * independently, keyed by controller+handler+throttler-name+ip — see
 * @nestjs/throttler dist/throttler.guard.js): today, every successful call to
 * any of the 7 routes below is ALSO silently metered against BOTH a
 * `favorites-mutation` bucket and a `lists-mutation` bucket that have nothing
 * to do with tracking. Harmless only by the accident that all three budgets
 * are currently 120/60s in THROTTLER_CONFIG — the moment any one of them is
 * tuned independently, this becomes a real premature-429 bug. This spec
 * asserts the decorator metadata directly via a bare `Reflector` (no Nest
 * bootstrap) rather than an HTTP flood, for the same reason spelled out in
 * the sibling spec: with identical limits, a flood test cannot distinguish
 * "buggy" from "fixed".
 *
 * FIX: add `'favorites-mutation': true` AND `'lists-mutation': true` to the
 * `@SkipThrottle({...})` on ALL 7 mutation handlers below in
 * apps/api/src/tracking/interface/tracking.controller.ts:
 *   - createTrackedItem          (POST   items)
 *   - updateTrackedItemStatus    (PATCH  items/:trackedItemId/status)
 *   - deleteTrackedItem          (DELETE items/:trackedItemId)
 *   - markEpisodeWatched         (POST   episodes/:episodeId/watched)
 *   - unmarkEpisodeWatched       (DELETE episodes/:episodeId/watched)
 *   - markSeasonWatched          (POST   items/:trackedItemId/seasons/:seasonNumber/watched)
 *   - markUpToEpisode            (POST   items/:trackedItemId/episodes/:episodeId/watched-up-to)
 * so each ends up skipped for every named throttler in `THROTTLER_CONFIG`
 * except its own (`tracking-mutation`). The three GET routes (`getProgress`,
 * `getNextEpisode`, `listLibrary`) carry no `@UseGuards(ThrottlerGuard)` at
 * all and are intentionally out of scope for this spec.
 * ============================================================================
 */

// Same non-exported @nestjs/throttler v6.5.0 metadata-key convention as
// favorites.controller.skip-throttle.spec.ts — see that file's comment for
// the full rationale (verified against dist/throttler.decorator.js).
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

describe('TrackingController mutation routes — throttler isolation (SkipThrottle completeness)', () => {
  it('sanity: THROTTLER_CONFIG declares more than one named throttler (otherwise this spec proves nothing)', () => {
    expect(ALL_THROTTLER_NAMES.length).toBeGreaterThan(1);
  });

  const ownThrottlerName = 'tracking-mutation';
  const routes: Array<{ description: string; handler: (...args: never[]) => unknown }> = [
    { description: 'createTrackedItem (POST items)', handler: TrackingController.prototype.createTrackedItem },
    {
      description: 'updateTrackedItemStatus (PATCH items/:trackedItemId/status)',
      handler: TrackingController.prototype.updateTrackedItemStatus,
    },
    {
      description: 'deleteTrackedItem (DELETE items/:trackedItemId)',
      handler: TrackingController.prototype.deleteTrackedItem,
    },
    {
      description: 'markEpisodeWatched (POST episodes/:episodeId/watched)',
      handler: TrackingController.prototype.markEpisodeWatched,
    },
    {
      description: 'unmarkEpisodeWatched (DELETE episodes/:episodeId/watched)',
      handler: TrackingController.prototype.unmarkEpisodeWatched,
    },
    {
      description: 'markSeasonWatched (POST items/:trackedItemId/seasons/:seasonNumber/watched)',
      handler: TrackingController.prototype.markSeasonWatched,
    },
    {
      description: 'unmarkSeasonWatched (DELETE items/:trackedItemId/seasons/:seasonNumber/watched)',
      handler: TrackingController.prototype.unmarkSeasonWatched,
    },
    {
      description: 'markShowWatched (POST items/:trackedItemId/watched)',
      handler: TrackingController.prototype.markShowWatched,
    },
    {
      description: 'unmarkShowWatched (DELETE items/:trackedItemId/watched)',
      handler: TrackingController.prototype.unmarkShowWatched,
    },
    {
      description: 'markUpToEpisode (POST items/:trackedItemId/episodes/:episodeId/watched-up-to)',
      handler: TrackingController.prototype.markUpToEpisode,
    },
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

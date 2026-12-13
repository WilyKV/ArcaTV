import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { CatalogController } from './catalog.controller.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Mirrors apps/api/src/ratings/interface/ratings.controller.skip-throttle.spec.ts
 * / tracking.controller.skip-throttle.spec.ts / favorites.controller.skip-throttle.spec.ts
 * / lists.controller.skip-throttle.spec.ts EXACTLY: `@nestjs/throttler`'s
 * `ThrottlerGuard.canActivate` meters every NON-skipped named throttler
 * independently, keyed by controller+handler+throttler-name+ip. A route that
 * only declares its OWN `@Throttle({...})` without an EXHAUSTIVE
 * `@SkipThrottle({...})` covering every OTHER named throttler in
 * `THROTTLER_CONFIG` is silently ALSO metered against every one of those
 * unrelated buckets — harmless only by the accident that several mutation
 * budgets currently happen to share the same 120/60s shape; the moment any
 * one of them is tuned independently, this becomes a real premature-429 bug.
 *
 * Today `CatalogController`'s three throttled routes each carry:
 *
 *   @SkipThrottle({ default: true, 'catalog-detail'|'catalog-search': true, 'ratings-mutation': true })
 *
 * which OMITS `'tracking-mutation'`, `'favorites-mutation'`, AND
 * `'lists-mutation'` — three buckets added to `THROTTLER_CONFIG` by sibling
 * modules that this controller has never been updated to skip. This spec
 * computes the expected skip set dynamically FROM `THROTTLER_CONFIG` (never
 * hardcoded), so it is self-enforcing: it goes red the moment any new named
 * throttler is added anywhere in the app without this controller's
 * `@SkipThrottle({...})` lists being updated to skip it too.
 *
 * FIX: on EACH of `search`, `getShow`, `getMovie` in catalog.controller.ts,
 * add `'tracking-mutation': true`, `'favorites-mutation': true`, and
 * `'lists-mutation': true` to the existing `@SkipThrottle({...})` call (in
 * addition to whatever it already skips), so each route ends up skipped for
 * every named throttler in `THROTTLER_CONFIG` except its own
 * (`'catalog-search'` for `search`, `'catalog-detail'` for `getShow`/`getMovie`).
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

describe('CatalogController throttled routes — throttler isolation (SkipThrottle completeness)', () => {
  it('sanity: THROTTLER_CONFIG declares more than one named throttler (otherwise this spec proves nothing)', () => {
    expect(ALL_THROTTLER_NAMES.length).toBeGreaterThan(1);
  });

  it('sanity: THROTTLER_CONFIG declares both catalog-search and catalog-detail throttlers', () => {
    expect(ALL_THROTTLER_NAMES).toEqual(expect.arrayContaining(['catalog-search', 'catalog-detail']));
  });

  const routes: Array<{
    description: string;
    handler: (...args: never[]) => unknown;
    ownThrottlerName: string;
  }> = [
    { description: 'search (GET /catalog/search)', handler: CatalogController.prototype.search, ownThrottlerName: 'catalog-search' },
    { description: 'getShow (GET /catalog/shows/:tmdbId)', handler: CatalogController.prototype.getShow, ownThrottlerName: 'catalog-detail' },
    { description: 'getMovie (GET /catalog/movies/:tmdbId)', handler: CatalogController.prototype.getMovie, ownThrottlerName: 'catalog-detail' },
    { description: 'getSummary (POST /catalog/summary)', handler: CatalogController.prototype.getSummary, ownThrottlerName: 'catalog-detail' },
    { description: 'getTrending (GET /catalog/trending)', handler: CatalogController.prototype.getTrending, ownThrottlerName: 'catalog-detail' },
    { description: 'getShowRecommendations (GET /catalog/shows/:tmdbId/recommendations)', handler: CatalogController.prototype.getShowRecommendations, ownThrottlerName: 'catalog-detail' },
    { description: 'getMovieRecommendations (GET /catalog/movies/:tmdbId/recommendations)', handler: CatalogController.prototype.getMovieRecommendations, ownThrottlerName: 'catalog-detail' },
  ];

  it.each(routes)(
    '$description consumes ONLY its own named throttler bucket — every OTHER named throttler in THROTTLER_CONFIG must be skipped',
    ({ handler, ownThrottlerName }) => {
      const expectedSkipped = ALL_THROTTLER_NAMES.filter((name) => name !== ownThrottlerName).sort();

      const actuallySkipped = skippedThrottlerNames(handler).sort();

      expect(actuallySkipped).toEqual(expectedSkipped);
    },
  );
});

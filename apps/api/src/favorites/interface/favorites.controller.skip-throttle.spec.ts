import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { FavoritesController } from './favorites.controller.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (code review Mineur — throttler cross-talk)
 * ============================================================================
 * `FavoritesController`'s two mutation routes (`addFavorite`, `removeFavorite`)
 * declare `@Throttle({ 'favorites-mutation': { limit: 120, ttl: 60_000 } })`
 * but their `@SkipThrottle({...})` only lists `default`, `catalog-search`,
 * `catalog-detail`, `tracking-mutation` — it OMITS `'lists-mutation': true`.
 *
 * Why this matters even though `lists-mutation`'s budget (120/60s) currently
 * happens to equal `favorites-mutation`'s: `ThrottlerGuard.canActivate`
 * (@nestjs/throttler dist/throttler.guard.js) iterates EVERY named throttler
 * registered in the shared `THROTTLER_CONFIG` and, for each one NOT skipped
 * for the current handler, increments a SEPARATE storage counter keyed by
 * `sha256(ControllerClass-handlerName-throttlerName-ip)` and sets a
 * `X-RateLimit-*-lists-mutation` response header pair — on EVERY response,
 * including a plain 200/201. Concretely: today, every successful call to
 * `POST /favorites` and `DELETE /favorites/:id` is ALSO silently metered
 * against a `lists-mutation` budget that has nothing to do with this route.
 * This is harmless only by the accident that both limits are currently
 * 120/60s; the moment either budget's `limit`/`ttl` is tuned independently (a
 * very plausible future change), this becomes a real premature-429 /
 * budget-confusion bug. There is no cross-talk with `ListsController` ITSELF
 * (the storage key already includes the controller+handler name), so an HTTP
 * flood test cannot distinguish "buggy" from "fixed" while the limits match
 * — see the throttler.guard.js trace above. That is why this spec asserts
 * the DECORATOR METADATA directly (mirrors `public.decorator.spec.ts`'s
 * approach: a bare `Reflector` against `Controller.prototype.handlerName`, no
 * Nest module bootstrap required) instead of driving a flood through a live
 * `INestApplication`.
 *
 * FIX: add `'lists-mutation': true` to the `@SkipThrottle({...})` on BOTH
 * `addFavorite` and `removeFavorite` in
 * apps/api/src/favorites/interface/favorites.controller.ts, so each mutation
 * route ends up skipped for every named throttler in `THROTTLER_CONFIG`
 * except its own (`favorites-mutation`).
 * ============================================================================
 */

// @nestjs/throttler v6.5.0 does not re-export this constant from its package
// index (`import { THROTTLER_SKIP } from '@nestjs/throttler'` resolves to
// `undefined` — verified empirically). `SkipThrottle`'s own source
// (dist/throttler.decorator.js) writes ONE metadata entry PER throttler name
// under the key `THROTTLER_SKIP + name` (e.g. `'THROTTLER:SKIPlists-mutation'`),
// via `Reflect.defineMetadata(key, skip[key], descriptor.value)` — keyed on
// the method's function reference itself, not `(prototype, propertyKey)`.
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

describe('FavoritesController mutation routes — throttler isolation (SkipThrottle completeness)', () => {
  it('sanity: THROTTLER_CONFIG declares more than one named throttler (otherwise this spec proves nothing)', () => {
    expect(ALL_THROTTLER_NAMES.length).toBeGreaterThan(1);
  });

  const routes: Array<{ description: string; handler: (...args: never[]) => unknown; ownThrottlerName: string }> = [
    {
      description: 'addFavorite (POST /favorites)',
      handler: FavoritesController.prototype.addFavorite,
      ownThrottlerName: 'favorites-mutation',
    },
    {
      description: 'removeFavorite (DELETE /favorites/:favoriteId)',
      handler: FavoritesController.prototype.removeFavorite,
      ownThrottlerName: 'favorites-mutation',
    },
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

import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { ListsController } from './lists.controller.js';

/**
 * ============================================================================
 * CONTROL SPEC — expected GREEN today, NOT one of the two review defects.
 * ============================================================================
 * `ListsController`'s 6 mutation routes already declare a COMPLETE
 * `@SkipThrottle({ default, 'catalog-search', 'catalog-detail',
 * 'tracking-mutation', 'favorites-mutation' })` — every other named throttler
 * in `THROTTLER_CONFIG` besides their own (`lists-mutation`). This spec exists
 * as a POSITIVE CONTROL for the assertion mechanism shared with the sibling
 * (currently RED) specs:
 *   - apps/api/src/favorites/interface/favorites.controller.skip-throttle.spec.ts
 *   - apps/api/src/tracking/interface/tracking.controller.skip-throttle.spec.ts
 * If this file ever went red, it would mean either `ListsController` itself
 * regressed, OR the shared `skippedThrottlerNames`/`THROTTLER_SKIP` reflection
 * approach broke — in which case the other two specs' red status would no
 * longer be trustworthy evidence of the reviewed bug. Keep this file green
 * whenever those two are fixed.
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

describe('ListsController mutation routes — throttler isolation (SkipThrottle completeness, control spec)', () => {
  it('sanity: THROTTLER_CONFIG declares more than one named throttler (otherwise this spec proves nothing)', () => {
    expect(ALL_THROTTLER_NAMES.length).toBeGreaterThan(1);
  });

  const ownThrottlerName = 'lists-mutation';
  const routes: Array<{ description: string; handler: (...args: never[]) => unknown }> = [
    { description: 'createList (POST /lists)', handler: ListsController.prototype.createList },
    { description: 'renameList (PATCH /lists/:listId)', handler: ListsController.prototype.renameList },
    { description: 'deleteList (DELETE /lists/:listId)', handler: ListsController.prototype.deleteList },
    { description: 'addListItem (POST /lists/:listId/items)', handler: ListsController.prototype.addListItem },
    {
      description: 'removeListItem (DELETE /lists/:listId/items/:itemId)',
      handler: ListsController.prototype.removeListItem,
    },
    { description: 'reorderListItems (POST /lists/:listId/reorder)', handler: ListsController.prototype.reorderListItems },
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

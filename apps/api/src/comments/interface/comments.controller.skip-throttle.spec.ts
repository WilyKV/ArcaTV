import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { CommentsController } from './comments.controller.js';

/**
 * Mirrors ratings.controller.skip-throttle.spec.ts. Comments deliberately
 * REUSE the shared `ratings-mutation` throttler bucket (no new bucket is added
 * to THROTTLER_CONFIG — that would force exhaustive @SkipThrottle edits across
 * every other module). Each comment mutation route must therefore skip every
 * OTHER named throttler so it is metered against `ratings-mutation` only.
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

describe('CommentsController mutation routes — throttler isolation (SkipThrottle completeness)', () => {
  it('sanity: THROTTLER_CONFIG declares more than one named throttler', () => {
    expect(ALL_THROTTLER_NAMES.length).toBeGreaterThan(1);
  });

  const ownThrottlerName = 'ratings-mutation';
  const routes: Array<{ description: string; handler: (...args: never[]) => unknown }> = [
    { description: 'upsertComment (POST /comments)', handler: CommentsController.prototype.upsertComment },
    { description: 'deleteComment (DELETE /comments/:commentId)', handler: CommentsController.prototype.deleteComment },
  ];

  it.each(routes)(
    '$description consumes ONLY the ratings-mutation bucket — every OTHER named throttler must be skipped',
    ({ handler }) => {
      const expectedSkipped = ALL_THROTTLER_NAMES.filter((name) => name !== ownThrottlerName).sort();
      const actuallySkipped = skippedThrottlerNames(handler).sort();
      expect(actuallySkipped).toEqual(expectedSkipped);
    },
  );
});

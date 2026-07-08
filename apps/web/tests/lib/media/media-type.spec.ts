/**
 * RED phase — T4a (Module C, front, catalog search).
 *
 * Production code under test does not exist yet:
 *   - src/lib/media/media-type.ts (toWireMediaType)
 *
 * `mediaSearchResultSchema.mediaType` (from `@bingelog/shared`) is upper-case
 * ('SHOW' | 'MOVIE'), but the detail routing (T4b) and tracking features use
 * the lower-case wire literals ('show' | 'movie'). `toWireMediaType` is the
 * single place that bridges the two so MediaCard (and later the "add to
 * tracking" action) never re-declare this mapping inline.
 */
import { describe, expect, it } from 'vitest';

import { MediaType } from '@bingelog/shared';

import { toWireMediaType } from '../../../src/lib/media/media-type.js';

describe('toWireMediaType', () => {
  it('should return "show" when given MediaType.SHOW', () => {
    expect(toWireMediaType(MediaType.SHOW)).toBe('show');
  });

  it('should return "movie" when given MediaType.MOVIE', () => {
    expect(toWireMediaType(MediaType.MOVIE)).toBe('movie');
  });
});

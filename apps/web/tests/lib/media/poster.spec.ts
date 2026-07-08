/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/lib/media/poster.ts (posterUrl)
 *
 * Pure function, no mocking required.
 */
import { describe, expect, it } from 'vitest';

import { posterUrl } from '../../../src/lib/media/poster.js';

describe('posterUrl', () => {
  it('should build a TMDB image URL with the default size when only posterPath is provided', () => {
    const result = posterUrl('/abc123.jpg');

    expect(result).toBe('https://image.tmdb.org/t/p/w342/abc123.jpg');
  });

  it('should build a TMDB image URL with the given size when a size is provided', () => {
    const result = posterUrl('/abc123.jpg', 'w500');

    expect(result).toBe('https://image.tmdb.org/t/p/w500/abc123.jpg');
  });

  it('should return null when posterPath is null', () => {
    const result = posterUrl(null);

    expect(result).toBeNull();
  });

  it('should return null when posterPath is null regardless of the size argument', () => {
    const result = posterUrl(null, 'w500');

    expect(result).toBeNull();
  });
});

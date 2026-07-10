/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/components/ui/PosterImage.tsx
 *   - src/lib/media/poster.ts (posterUrl, exercised indirectly through the
 *     rendered `src`; see tests/lib/media/poster.spec.ts for its own unit
 *     coverage)
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PosterImage } from '../../../src/components/ui/PosterImage.js';

describe('PosterImage', () => {
  it('should render an <img> with the TMDB poster URL and the given alt text when posterPath is provided', () => {
    render(<PosterImage posterPath="/abc123.jpg" alt="Example title" />);

    const img = screen.getByRole('img', { name: 'Example title' });
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', 'https://image.tmdb.org/t/p/w342/abc123.jpg');
  });

  it('should render an accessible placeholder (not an <img>) when posterPath is null', () => {
    render(<PosterImage posterPath={null} alt="Example title" />);

    const placeholder = screen.getByRole('img', { name: 'Example title' });
    expect(placeholder.tagName).not.toBe('IMG');
  });
});

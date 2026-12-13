/**
 * MediaFicheHeader — the immersive fiche hero (blurred cover backdrop +
 * gradient, poster, title/year, children). Pure presentational component.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MediaFicheHeader } from '../../../src/features/media/components/MediaFicheHeader.js';

describe('MediaFicheHeader', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders the title, year and children', () => {
    render(
      <MediaFicheHeader posterPath="/poster.jpg" title="Game of Thrones" year="2011">
        <p>child content</p>
      </MediaFicheHeader>,
    );

    expect(screen.getByRole('heading', { name: 'Game of Thrones' })).toBeInTheDocument();
    expect(screen.getByText('2011')).toBeInTheDocument();
    expect(screen.getByText('child content')).toBeInTheDocument();
  });

  it('renders the poster image (accessible) and a decorative blurred backdrop of the same cover', () => {
    render(<MediaFicheHeader posterPath="/poster.jpg" title="Game of Thrones" year={null} />);

    // The poster carries the accessible name.
    const poster = screen.getByRole('img', { name: 'Game of Thrones' });
    expect(poster).toHaveAttribute('src', expect.stringContaining('/poster.jpg'));

    // The blurred backdrop is decorative: aria-hidden, empty alt → not exposed
    // as an image to assistive tech, so it must NOT add a second named image.
    expect(screen.getAllByRole('img', { name: 'Game of Thrones' })).toHaveLength(1);
    const decorative = document.body.querySelector('img[alt=""]');
    expect(decorative).not.toBeNull();
    expect(decorative).toHaveClass('blur-2xl');
  });

  it('omits the year when null', () => {
    render(<MediaFicheHeader posterPath={null} title="No Year" year={null} />);
    expect(screen.getByRole('heading', { name: 'No Year' })).toBeInTheDocument();
  });

  it('renders no backdrop image when there is no poster (placeholder poster only)', () => {
    render(<MediaFicheHeader posterPath={null} title="No Poster" year="2020" />);
    // No <img> at all (poster falls back to a role="img" placeholder div, and
    // there is no cover to blur).
    expect(document.body.querySelector('img')).toBeNull();
    expect(screen.getByRole('img', { name: 'No Poster' })).toBeInTheDocument();
  });
});

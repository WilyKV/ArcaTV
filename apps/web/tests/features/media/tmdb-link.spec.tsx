import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import i18n from '../../../src/i18n/index.js';
import { TmdbLink } from '../../../src/features/media/components/TmdbLink.js';
import { tmdbPageUrl } from '../../../src/lib/media/tmdb-link.js';

describe('tmdbPageUrl', () => {
  it('builds the TMDB tv URL for a show', () => {
    expect(tmdbPageUrl('show', 1399)).toBe('https://www.themoviedb.org/tv/1399');
  });

  it('builds the TMDB movie URL for a movie', () => {
    expect(tmdbPageUrl('movie', 603)).toBe('https://www.themoviedb.org/movie/603');
  });
});

describe('TmdbLink', () => {
  it('renders an external link to the TMDB page', () => {
    render(<TmdbLink mediaType="show" tmdbId={1399} />);

    const link = screen.getByRole('link', { name: new RegExp(i18n.t('media.tmdbDetails'), 'i') });
    expect(link).toHaveAttribute('href', 'https://www.themoviedb.org/tv/1399');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });
});

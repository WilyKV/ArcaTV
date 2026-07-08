/**
 * RED phase — T4a (Module C, front, catalog search).
 *
 * Production code under test does not exist yet:
 *   - src/components/MediaCard.tsx
 *   - the `media.type.show` / `media.type.movie` i18n keys
 *
 * `src/lib/media/media-type.ts` (toWireMediaType) is expected to already
 * exist by the time these tests run (see tests/lib/media/media-type.spec.ts,
 * RED-covered separately) — MediaCard is expected to use it internally to
 * bridge `MediaSearchResult.mediaType` (upper-case 'SHOW' | 'MOVIE') to the
 * lower-case `/shows` / `/movies` detail-route segments, so these tests
 * don't call it directly, only assert on the rendered `href`.
 *
 * Rendered in isolation (no router/query wrapper), same convention as
 * tests/features/library/library-card.spec.tsx: the detail link only needs
 * to produce an `<a href>` in the DOM (a real anchor or an unregistered
 * TanStack `<Link>` both qualify), since the `/shows/$tmdbId` and
 * `/movies/$tmdbId` detail routes don't exist in src/router.tsx yet (T4b).
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MediaType, type MediaSearchResult } from '@bingelog/shared';

import { MediaCard } from '../../src/components/MediaCard.js';
import i18n from '../../src/i18n/index.js';

const showResult: MediaSearchResult = {
  tmdbId: 1399,
  title: 'Game of Thrones',
  originalTitle: 'Game of Thrones',
  year: 2011,
  posterPath: '/poster.jpg',
  mediaType: MediaType.SHOW,
};

const movieResult: MediaSearchResult = {
  tmdbId: 155,
  title: 'The Dark Knight',
  originalTitle: 'The Dark Knight',
  year: null,
  posterPath: null,
  mediaType: MediaType.MOVIE,
};

describe('MediaCard', () => {
  it('should render the title and the poster with the title as alt text', () => {
    render(<MediaCard result={showResult} />);

    expect(screen.getByText('Game of Thrones')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Game of Thrones' })).toBeInTheDocument();
  });

  it('should link to the show detail route when mediaType is SHOW', () => {
    render(<MediaCard result={showResult} />);

    expect(screen.getByRole('link', { name: /Game of Thrones/ })).toHaveAttribute('href', '/shows/1399');
  });

  it('should link to the movie detail route when mediaType is MOVIE', () => {
    render(<MediaCard result={movieResult} />);

    expect(screen.getByRole('link', { name: /The Dark Knight/ })).toHaveAttribute('href', '/movies/155');
  });

  it('should display the year when present', () => {
    render(<MediaCard result={showResult} />);

    expect(screen.getByText('2011')).toBeInTheDocument();
  });

  it('should not display any year when it is null', () => {
    render(<MediaCard result={movieResult} />);

    expect(screen.queryByText(/^\d{4}$/)).not.toBeInTheDocument();
  });

  it('should render the i18n type badge for a show', () => {
    render(<MediaCard result={showResult} />);

    expect(screen.getByText(i18n.t('media.type.show'))).toBeInTheDocument();
  });

  it('should render the i18n type badge for a movie', () => {
    render(<MediaCard result={movieResult} />);

    expect(screen.getByText(i18n.t('media.type.movie'))).toBeInTheDocument();
  });
});

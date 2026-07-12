/**
 * RED phase — E1 tranche 1 (accueil « Séance », rangée horizontale de posters).
 *
 * Production code under test does not exist yet:
 *   - src/components/ui/MediaCarousel.tsx
 *
 * MediaCarousel is a purely presentational component: it receives
 * already-translated labels (`title`, `seeMoreLabel`) from its caller, so no
 * i18n setup is exercised here (unlike LibraryCard, which resolves
 * `tracking.status.*` keys itself). Rendered in isolation, no router
 * wrapper: item/see-more links are expected to be plain anchor-like
 * elements (a real <a href> or an unregistered TanStack <Link>, both render
 * an <a> in the DOM) — see tests/features/library/library-card.spec.tsx for
 * the same reasoning applied to LibraryCard's detail link. These tests only
 * assert on the rendered `href` and accessible name/role, so they hold
 * regardless of that implementation choice.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { MediaCarouselItem } from '../../../src/components/ui/MediaCarousel.js';
import { MediaCarousel } from '../../../src/components/ui/MediaCarousel.js';

const showItem: MediaCarouselItem = {
  key: 'show-100',
  href: '/shows/100',
  title: 'A Great Show',
  posterPath: '/show-poster.jpg',
  progressPercent: 40,
};

const movieItem: MediaCarouselItem = {
  key: 'movie-200',
  href: '/movies/200',
  title: 'A Great Movie',
  posterPath: null,
  // Movies have no completion percentage (InitialPrompt.md): progressPercent
  // is absent, not zero.
};

const thirdItem: MediaCarouselItem = {
  key: 'show-300',
  href: '/shows/300',
  title: 'A Third Show',
  posterPath: '/third-poster.jpg',
  progressPercent: 0,
};

describe('MediaCarousel', () => {
  describe('section title', () => {
    it('should render the given title as an accessible heading', () => {
      render(<MediaCarousel title="Continuer" items={[]} />);

      expect(screen.getByRole('heading', { name: 'Continuer' })).toBeInTheDocument();
    });
  });

  describe('see more link', () => {
    it('should render a "voir plus" link pointing to seeMoreHref, named after seeMoreLabel, when both are provided', () => {
      render(
        <MediaCarousel
          title="Continuer"
          items={[showItem]}
          seeMoreHref="/library?status=watching"
          seeMoreLabel="Voir toute la bibliothèque"
        />,
      );

      const seeMoreLink = screen.getByRole('link', { name: 'Voir toute la bibliothèque' });
      expect(seeMoreLink).toHaveAttribute('href', '/library?status=watching');
    });

    it('should fall back to the section title as the accessible name of the "see more" link when seeMoreLabel is not provided', () => {
      render(<MediaCarousel title="Continuer" items={[showItem]} seeMoreHref="/library?status=watching" />);

      expect(screen.getByRole('link', { name: 'Continuer' })).toHaveAttribute('href', '/library?status=watching');
    });

    it('should not render a "see more" link when seeMoreHref is not provided', () => {
      render(<MediaCarousel title="Continuer" items={[showItem]} />);

      // Only per-item links should exist; none of them is named after the
      // section title or a dedicated seeMoreLabel.
      expect(screen.queryByRole('link', { name: 'Continuer' })).not.toBeInTheDocument();
    });
  });

  describe('items list', () => {
    it('should render one listitem per item, in the given order', () => {
      render(<MediaCarousel title="Continuer" items={[showItem, movieItem, thirdItem]} />);

      const listItems = screen.getAllByRole('listitem');
      expect(listItems).toHaveLength(3);
      expect(within(listItems[0]!).getByText('A Great Show')).toBeInTheDocument();
      expect(within(listItems[1]!).getByText('A Great Movie')).toBeInTheDocument();
      expect(within(listItems[2]!).getByText('A Third Show')).toBeInTheDocument();
    });

    it('should render, for each item, a link to its href with a poster whose alt text is the item title', () => {
      render(<MediaCarousel title="Continuer" items={[showItem, movieItem]} />);

      const showListItem = screen.getAllByRole('listitem')[0]!;
      const showLink = within(showListItem).getByRole('link', { name: /A Great Show/ });
      expect(showLink).toHaveAttribute('href', '/shows/100');
      expect(within(showListItem).getByRole('img', { name: 'A Great Show' })).toBeInTheDocument();
      expect(within(showListItem).getByText('A Great Show')).toBeInTheDocument();

      const movieListItem = screen.getAllByRole('listitem')[1]!;
      const movieLink = within(movieListItem).getByRole('link', { name: /A Great Movie/ });
      expect(movieLink).toHaveAttribute('href', '/movies/200');
      expect(within(movieListItem).getByRole('img', { name: 'A Great Movie' })).toBeInTheDocument();
    });

    it('should render the list container with role="list"', () => {
      render(<MediaCarousel title="Continuer" items={[showItem]} />);

      expect(screen.getByRole('list')).toBeInTheDocument();
    });
  });

  describe('progress bar', () => {
    it('should render a progressbar with aria-valuenow/valuemin/valuemax and the matching percent text when progressPercent is a number', () => {
      render(<MediaCarousel title="Continuer" items={[showItem]} />);

      const showListItem = screen.getAllByRole('listitem')[0]!;
      const progressBar = within(showListItem).getByRole('progressbar');
      expect(progressBar).toHaveAttribute('aria-valuenow', '40');
      expect(progressBar).toHaveAttribute('aria-valuemin', '0');
      expect(progressBar).toHaveAttribute('aria-valuemax', '100');
      expect(within(showListItem).getByText('40%')).toBeInTheDocument();
    });

    it('should render a progressbar even when progressPercent is 0 (falsy but a valid number)', () => {
      render(<MediaCarousel title="Continuer" items={[thirdItem]} />);

      const listItem = screen.getAllByRole('listitem')[0]!;
      expect(within(listItem).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
      expect(within(listItem).getByText('0%')).toBeInTheDocument();
    });

    it('should not render a progressbar when progressPercent is undefined (e.g. a movie item)', () => {
      render(<MediaCarousel title="Continuer" items={[movieItem]} />);

      const listItem = screen.getAllByRole('listitem')[0]!;
      expect(within(listItem).queryByRole('progressbar')).not.toBeInTheDocument();
      expect(within(listItem).queryByText(/%/)).not.toBeInTheDocument();
    });

    it('should not render a progressbar when progressPercent is explicitly null', () => {
      const itemWithNullProgress: MediaCarouselItem = { ...showItem, progressPercent: null };

      render(<MediaCarousel title="Continuer" items={[itemWithNullProgress]} />);

      const listItem = screen.getAllByRole('listitem')[0]!;
      expect(within(listItem).queryByRole('progressbar')).not.toBeInTheDocument();
      expect(within(listItem).queryByText(/%/)).not.toBeInTheDocument();
    });
  });

  describe('empty items', () => {
    it('should render the section title but no listitem, and not crash, when items is empty', () => {
      render(<MediaCarousel title="Continuer" items={[]} />);

      expect(screen.getByRole('heading', { name: 'Continuer' })).toBeInTheDocument();
      expect(screen.queryAllByRole('listitem')).toHaveLength(0);
      expect(screen.queryAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('/shows/'))).toHaveLength(
        0,
      );
    });

    it('should still render an empty list container (role="list") when items is empty', () => {
      render(<MediaCarousel title="Continuer" items={[]} />);

      expect(screen.getByRole('list')).toBeInTheDocument();
    });
  });
});

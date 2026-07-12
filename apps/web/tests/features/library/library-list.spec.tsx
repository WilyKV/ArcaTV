/**
 * RED phase — E3 (Library grid/list view toggle: the list view itself).
 *
 * Production code under test does not exist yet:
 *   - src/features/library/components/LibraryList.tsx, exporting BOTH:
 *       - `LibraryList` (container: one row per LibraryItem)
 *       - `LibraryListItem` (a single row, mirroring LibraryCard's props
 *         shape: `{ item: LibraryItem }`)
 *   - the `library.viewGrid` / `library.viewList` i18n keys are not needed by
 *     THIS file directly, but see library-page.spec.tsx for the toggle
 *     control that switches into this view.
 *
 * Design decisions baked into these tests (for the Green-phase developer),
 * deliberately mirroring library-card.spec.tsx wherever the two views share
 * the same underlying LibraryItem fields:
 *
 *   - `LibraryList` renders a container with `role="list"` (e.g. a native
 *     `<ul>` — add an explicit `role="list"` on it regardless, because
 *     Safari drops the implicit list role when `list-style: none` is applied,
 *     which Tailwind's preflight does). Each row is a `<li>`; add an explicit
 *     `role="listitem"` on it too, for the same reason.
 *   - Each row (`LibraryListItem`) is built around a single accessible link
 *     to the detail route — `/shows/:tmdbId` for a show, `/movies/:tmdbId`
 *     for a movie — exactly like `LibraryCard`, so the whole row is
 *     clickable/keyboard-focusable as one control.
 *   - Each row shows: a poster thumbnail (`img` with the item's title as
 *     `alt`), the title, the i18n status badge (`tracking.status.<effectiveStatus>`,
 *     NOT the raw `status` — same derived-status rule as LibraryCard), the
 *     watch progress for a show (a `role="progressbar"` with
 *     `aria-valuenow`/min/max plus the visible `"<percent>%"` text — reuse
 *     the exact same pattern as LibraryCard, no progress bar at all for a
 *     movie), and the rating IF `item.rating !== null` (rendered behind
 *     `data-testid="library-list-rating"`, mirroring LibraryCard's own
 *     `library-card-rating` testid — a bare numeric value has no stable
 *     accessible role/name of its own, same rationale as documented in
 *     library-card.spec.tsx).
 *   - When `items` is empty, `LibraryList` renders the SAME EmptyState as
 *     `LibraryGrid` (title/description/`/search` CTA link) instead of an
 *     empty `<ul>` — list mode must never look broken just because the
 *     library happens to be empty.
 *
 * Rendered in isolation (no router/query wrapper), same convention as
 * library-card.spec.tsx: the detail link is asserted only on its rendered
 * `href`, so a plain `<a href>` or an unregistered TanStack `<Link>` both
 * satisfy these assertions.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TrackStatus, type LibraryItem } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
import { LibraryList, LibraryListItem } from '../../../src/features/library/components/LibraryList.js';

const showItem: LibraryItem = {
  trackedItemId: '11111111-1111-4111-8111-111111111111',
  mediaType: 'show',
  tmdbId: 100,
  title: 'A Great Show',
  posterPath: '/show-poster.jpg',
  status: TrackStatus.WATCHING,
  effectiveStatus: TrackStatus.WATCHING,
  rating: null,
  progress: { mediaType: 'show', watchedEpisodes: 4, totalEpisodes: 10, percent: 40 },
  updatedAt: new Date().toISOString(),
};

const movieItem: LibraryItem = {
  trackedItemId: '22222222-2222-4222-8222-222222222222',
  mediaType: 'movie',
  tmdbId: 200,
  title: 'A Great Movie',
  posterPath: null,
  status: TrackStatus.COMPLETED,
  effectiveStatus: TrackStatus.COMPLETED,
  rating: null,
  progress: { mediaType: 'movie', status: TrackStatus.COMPLETED },
  updatedAt: new Date().toISOString(),
};

describe('LibraryListItem', () => {
  it('should render the title, the poster (with title as alt text), the status badge and the completion percent for a show row', () => {
    render(<LibraryListItem item={showItem} />);

    expect(screen.getByText('A Great Show')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'A Great Show' })).toBeInTheDocument();
    expect(screen.getByText(i18n.t('tracking.status.WATCHING'))).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
  });

  it('should render a progressbar reflecting the show progress percent', () => {
    render(<LibraryListItem item={showItem} />);

    const progressbar = screen.getByRole('progressbar');
    expect(progressbar).toHaveAttribute('aria-valuenow', '40');
  });

  it('should link to the show detail route when the item is a show', () => {
    render(<LibraryListItem item={showItem} />);

    expect(screen.getByRole('link', { name: /A Great Show/ })).toHaveAttribute('href', '/shows/100');
  });

  it('should render the title and status badge without any completion percent or progressbar for a movie row', () => {
    render(<LibraryListItem item={movieItem} />);

    expect(screen.getByText('A Great Movie')).toBeInTheDocument();
    expect(screen.getByText(i18n.t('tracking.status.COMPLETED'))).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('should link to the movie detail route when the item is a movie', () => {
    render(<LibraryListItem item={movieItem} />);

    expect(screen.getByRole('link', { name: /A Great Movie/ })).toHaveAttribute('href', '/movies/200');
  });

  it('should render the DERIVED effectiveStatus on the badge, not the persisted status', () => {
    const derivedComplete: LibraryItem = {
      ...showItem,
      status: TrackStatus.WATCHING,
      effectiveStatus: TrackStatus.COMPLETED,
    };

    render(<LibraryListItem item={derivedComplete} />);

    expect(screen.getByText(i18n.t('tracking.status.COMPLETED'))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t('tracking.status.WATCHING'))).not.toBeInTheDocument();
  });

  describe('rating', () => {
    it('should display the numeric rating for a show row that has been rated', () => {
      const ratedShow: LibraryItem = { ...showItem, rating: 8 };

      render(<LibraryListItem item={ratedShow} />);

      expect(screen.getByTestId('library-list-rating')).toHaveTextContent('8');
    });

    it('should display the numeric rating for a movie row that has been rated', () => {
      const ratedMovie: LibraryItem = { ...movieItem, rating: 5 };

      render(<LibraryListItem item={ratedMovie} />);

      expect(screen.getByTestId('library-list-rating')).toHaveTextContent('5');
    });

    it('should not render any rating element for a show row that has not been rated (rating: null)', () => {
      render(<LibraryListItem item={showItem} />);

      expect(screen.queryByTestId('library-list-rating')).not.toBeInTheDocument();
    });

    it('should not render any rating element for a movie row that has not been rated (rating: null)', () => {
      render(<LibraryListItem item={movieItem} />);

      expect(screen.queryByTestId('library-list-rating')).not.toBeInTheDocument();
    });
  });
});

describe('LibraryList', () => {
  it('should render a list container with one row per item', () => {
    render(<LibraryList items={[showItem, movieItem]} />);

    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });

  it('should render each item as a row with its title and a link to its detail route', () => {
    render(<LibraryList items={[showItem, movieItem]} />);

    expect(screen.getByRole('link', { name: /A Great Show/ })).toHaveAttribute('href', '/shows/100');
    expect(screen.getByRole('link', { name: /A Great Movie/ })).toHaveAttribute('href', '/movies/200');
  });

  it('should preserve item order (rows appear in the same order as the items array)', () => {
    render(<LibraryList items={[showItem, movieItem]} />);

    const rows = screen.getAllByRole('listitem');
    expect(within(rows[0]!).getByText('A Great Show')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('A Great Movie')).toBeInTheDocument();
  });

  it('should render the EmptyState with a call to action linking to /search when there are no items', () => {
    render(<LibraryList items={[]} />);

    expect(screen.getByText(i18n.t('library.emptyTitle'))).toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links.some((link) => link.getAttribute('href') === '/search')).toBe(true);
  });

  it('should not render a role="list" container at all when there are no items (EmptyState replaces it)', () => {
    render(<LibraryList items={[]} />);

    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});

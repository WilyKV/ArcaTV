/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/features/library/components/LibraryCard.tsx
 *   - src/components/ui/PosterImage.tsx (used by the card)
 *   - the `tracking.status.*` i18n keys
 *
 * Rendered in isolation (no router/query wrapper): the card's detail link
 * is expected to be a plain anchor-like element (a real <a href> or an
 * unregistered TanStack <Link>, both render an <a> in the DOM), since the
 * `/shows/$tmdbId` and `/movies/$tmdbId` detail routes don't exist in
 * src/router.tsx yet (arriving in T4). These tests only assert on the
 * rendered `href`, so they hold regardless of that implementation choice.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TrackStatus, type LibraryItem } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
import { LibraryCard } from '../../../src/features/library/components/LibraryCard.js';

// NOTE (RED — derived "Terminé" status): the status badge now reads
// `item.effectiveStatus` (the read-time DERIVED status), NOT `item.status`
// (the persisted, explicit user intent). `effectiveStatus` is a required
// field of the shared `LibraryItem` contract (see
// packages/shared/tests/tracking.contract.spec.ts), so these baseline
// fixtures carry it too — here it matches `status` (nothing to derive), so the
// pre-existing badge assertions below still hold. The two dedicated tests
// further down pin the divergent WATCHING/COMPLETED cases the badge must
// follow. No new i18n keys: tracking.status.COMPLETED / .WATCHING already exist.
const showItem: LibraryItem = {
  trackedItemId: '11111111-1111-4111-8111-111111111111',
  mediaType: 'show',
  tmdbId: 100,
  title: 'A Great Show',
  posterPath: '/show-poster.jpg',
  status: TrackStatus.WATCHING,
  effectiveStatus: TrackStatus.WATCHING,
  // Required field of the extended LibraryItem contract (library overhaul v2);
  // neutral default here since no test below asserts on the rating value.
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

describe('LibraryCard', () => {
  it('should render the title, the poster (with title as alt text), the status badge and the completion percent for a show item', () => {
    render(<LibraryCard item={showItem} />);

    expect(screen.getByText('A Great Show')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'A Great Show' })).toBeInTheDocument();
    expect(screen.getByText(i18n.t('tracking.status.WATCHING'))).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
  });

  it('should link to the show detail route when the item is a show', () => {
    render(<LibraryCard item={showItem} />);

    expect(screen.getByRole('link', { name: /A Great Show/ })).toHaveAttribute('href', '/shows/100');
  });

  it('should render the title and status badge without any completion percent for a movie item', () => {
    render(<LibraryCard item={movieItem} />);

    expect(screen.getByText('A Great Movie')).toBeInTheDocument();
    expect(screen.getByText(i18n.t('tracking.status.COMPLETED'))).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('should link to the movie detail route when the item is a movie', () => {
    render(<LibraryCard item={movieItem} />);

    expect(screen.getByRole('link', { name: /A Great Movie/ })).toHaveAttribute('href', '/movies/200');
  });

  // The badge follows the DERIVED effectiveStatus, not the persisted status.
  it('should render the DERIVED effectiveStatus on the badge (COMPLETED "Terminé") for a WATCHING show that is fully watched', () => {
    const derivedComplete: LibraryItem = {
      ...showItem,
      status: TrackStatus.WATCHING,
      effectiveStatus: TrackStatus.COMPLETED,
    };

    render(<LibraryCard item={derivedComplete} />);

    expect(screen.getByText(i18n.t('tracking.status.COMPLETED'))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t('tracking.status.WATCHING'))).not.toBeInTheDocument();
  });

  it('should render the DERIVED effectiveStatus on the badge (WATCHING "En cours") for a COMPLETED show whose total grew after a resync', () => {
    const derivedWatching: LibraryItem = {
      ...showItem,
      status: TrackStatus.COMPLETED,
      effectiveStatus: TrackStatus.WATCHING,
    };

    render(<LibraryCard item={derivedWatching} />);

    expect(screen.getByText(i18n.t('tracking.status.WATCHING'))).toBeInTheDocument();
    expect(screen.queryByText(i18n.t('tracking.status.COMPLETED'))).not.toBeInTheDocument();
  });
});

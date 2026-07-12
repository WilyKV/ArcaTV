/**
 * RED phase — E5 tranche 2 (Module C, front, "Où regarder" — watch
 * providers, couche composant présentationnel).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/components/WhereToWatch.tsx
 *   - the following i18n keys (developer-added, exact copy not fixed by
 *     these tests — only the keys and their meaning are part of the
 *     contract under test):
 *       media.whereToWatch.title        — section heading
 *       media.whereToWatch.flatrate     — "streaming" subgroup label
 *       media.whereToWatch.rent         — "rent" subgroup label
 *       media.whereToWatch.buy          — "buy" subgroup label
 *       media.whereToWatch.unavailable  — shown when flatrate/rent/buy are
 *                                         all empty (no provider available
 *                                         in the requested region)
 *
 * Props under test: `{ data, isPending, isError }` where `data` is a
 * `WatchProvidersResponse | undefined` (the shape returned by
 * useWatchProviders — see use-watch-providers.spec.tsx), mirroring the
 * "hook does the fetching, component only renders the resulting state"
 * split already used by NextEpisodePanel/useNextEpisode.
 *
 * WhereToWatch is a pure presentational component (props only — no hooks,
 * no query/router context), so it is rendered here in isolation, with no
 * QueryClient/router wrapper. Its wiring to useWatchProviders on
 * ShowFichePage/MovieFichePage is covered separately in
 * show-fiche-page.spec.tsx / movie-fiche-page.spec.tsx.
 *
 * Rendering choices fixed by these tests (documented here for the Green
 * phase developer):
 *   - Each non-empty category (flatrate/rent/buy) is rendered as a labelled
 *     subgroup containing a `role="list"` of providers (div-based, not
 *     `<ul>/<li>`, mirroring LibraryList.tsx's own documented rationale:
 *     Safari drops implicit list semantics under `list-style: none`).
 *   - Each provider renders its name as text; when `logoPath` is non-null,
 *     it additionally renders an `<img alt={name}>` — when `logoPath` is
 *     null, only the name text is rendered (no image element for that
 *     provider).
 *   - When `isPending` is true, an accessible loading indicator is shown
 *     (role="status", mirroring Spinner.tsx) and no provider/unavailable
 *     content is rendered.
 *   - When `isError` is true, the component renders nothing (returns null),
 *     mirroring ErrorBanner.tsx's own "no message → render nothing"
 *     minimalism — the fiche page's own top-level ErrorBanner already
 *     covers surfaced error messaging elsewhere; WhereToWatch failing is
 *     treated as a soft/non-blocking degradation, not a page-level error.
 *   - When `data` is defined and all three categories are empty, the
 *     "unavailable" message is shown instead of any subgroup/list.
 *   - The optional TMDB `link` (when non-null) is rendered as a link austere
 *     enough that these tests do not require it to exist — it is exercised
 *     only when present, and its absence is not asserted against.
 */
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WatchProvidersResponse } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
// Imported after the type-only imports above; the module itself does not
// exist yet, so this import is expected to fail at collection time (RED).
import { WhereToWatch } from '../../../src/features/media/components/WhereToWatch.js';

const fullWatchProviders: WatchProvidersResponse = {
  region: 'FR',
  link: 'https://www.themoviedb.org/tv/1399-watch',
  flatrate: [
    { providerId: 8, name: 'Netflix', logoPath: '/netflix-logo.png' },
    { providerId: 119, name: 'Amazon Prime Video', logoPath: null },
  ],
  rent: [{ providerId: 2, name: 'Apple TV', logoPath: '/apple-tv-logo.png' }],
  buy: [{ providerId: 3, name: 'Google Play Movies', logoPath: '/google-play-logo.png' }],
};

const emptyWatchProviders: WatchProvidersResponse = {
  region: 'FR',
  link: null,
  flatrate: [],
  rent: [],
  buy: [],
};

describe('WhereToWatch', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render the section title', () => {
    render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

    expect(screen.getByText(i18n.t('media.whereToWatch.title'))).toBeInTheDocument();
  });

  describe('when providers are available', () => {
    it('should render the flatrate subgroup label', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      expect(screen.getByText(i18n.t('media.whereToWatch.flatrate'))).toBeInTheDocument();
    });

    it('should render the rent subgroup label', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      expect(screen.getByText(i18n.t('media.whereToWatch.rent'))).toBeInTheDocument();
    });

    it('should render the buy subgroup label', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      expect(screen.getByText(i18n.t('media.whereToWatch.buy'))).toBeInTheDocument();
    });

    it('should render each flatrate provider name inside a role="list"', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      const lists = screen.getAllByRole('list');
      const flatrateList = lists.find((list) => within(list).queryByText('Netflix') !== null);
      expect(flatrateList).toBeDefined();
      expect(within(flatrateList!).getByText('Netflix')).toBeInTheDocument();
      expect(within(flatrateList!).getByText('Amazon Prime Video')).toBeInTheDocument();
    });

    it('should render an <img alt={name}> for a provider with a non-null logoPath', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      expect(screen.getByRole('img', { name: 'Netflix' })).toBeInTheDocument();
    });

    it('should not render an image for a provider with a null logoPath, only its name', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      expect(screen.queryByRole('img', { name: 'Amazon Prime Video' })).not.toBeInTheDocument();
      expect(screen.getByText('Amazon Prime Video')).toBeInTheDocument();
    });

    it('should render the rent provider name', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      expect(screen.getByText('Apple TV')).toBeInTheDocument();
    });

    it('should render the buy provider name', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      expect(screen.getByText('Google Play Movies')).toBeInTheDocument();
    });

    it('should not render the unavailable message', () => {
      render(<WhereToWatch data={fullWatchProviders} isPending={false} isError={false} />);

      expect(screen.queryByText(i18n.t('media.whereToWatch.unavailable'))).not.toBeInTheDocument();
    });
  });

  describe('when no provider is available in the region', () => {
    it('should render the unavailable message', () => {
      render(<WhereToWatch data={emptyWatchProviders} isPending={false} isError={false} />);

      expect(screen.getByText(i18n.t('media.whereToWatch.unavailable'))).toBeInTheDocument();
    });

    it('should not render any provider list', () => {
      render(<WhereToWatch data={emptyWatchProviders} isPending={false} isError={false} />);

      expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });

    it('should not render the flatrate/rent/buy subgroup labels', () => {
      render(<WhereToWatch data={emptyWatchProviders} isPending={false} isError={false} />);

      expect(screen.queryByText(i18n.t('media.whereToWatch.flatrate'))).not.toBeInTheDocument();
      expect(screen.queryByText(i18n.t('media.whereToWatch.rent'))).not.toBeInTheDocument();
      expect(screen.queryByText(i18n.t('media.whereToWatch.buy'))).not.toBeInTheDocument();
    });
  });

  describe('when the query is pending', () => {
    it('should render an accessible loading indicator (role="status")', () => {
      render(<WhereToWatch data={undefined} isPending={true} isError={false} />);

      expect(screen.getByRole('status')).toBeInTheDocument();
    });

    it('should not render the unavailable message while pending', () => {
      render(<WhereToWatch data={undefined} isPending={true} isError={false} />);

      expect(screen.queryByText(i18n.t('media.whereToWatch.unavailable'))).not.toBeInTheDocument();
    });

    it('should not render any provider list while pending', () => {
      render(<WhereToWatch data={undefined} isPending={true} isError={false} />);

      expect(screen.queryByRole('list')).not.toBeInTheDocument();
    });
  });

  describe('when the query has failed', () => {
    it('should render nothing', () => {
      const { container } = render(<WhereToWatch data={undefined} isPending={false} isError={true} />);

      expect(container).toBeEmptyDOMElement();
    });

    it('should not render the section title', () => {
      render(<WhereToWatch data={undefined} isPending={false} isError={true} />);

      expect(screen.queryByText(i18n.t('media.whereToWatch.title'))).not.toBeInTheDocument();
    });
  });
});

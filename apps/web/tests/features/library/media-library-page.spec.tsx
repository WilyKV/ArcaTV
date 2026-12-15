/**
 * Unified "Médiathèque" page (merges the former Séries / Films / Recherche
 * tabs). Mocks the data hooks directly (useLibrary + useSearch + discovery)
 * so each test drives the render states without a network/query layer.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MediaType,
  TrackStatus,
  type LibraryItem,
  type LibraryResponse,
  type MediaSearchResult,
  type SearchCatalogResult,
} from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface QueryLike<T> {
  readonly data: T | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

const useLibraryMock = vi.hoisted(() => vi.fn<() => QueryLike<LibraryResponse>>());
const useSearchMock = vi.hoisted(() => vi.fn<() => QueryLike<SearchCatalogResult>>());
const useTrendingMock = vi.hoisted(() => vi.fn<() => QueryLike<SearchCatalogResult>>());
const useRecommendationsMock = vi.hoisted(() => vi.fn<() => QueryLike<SearchCatalogResult>>());

vi.mock('../../../src/features/library/hooks/use-library.js', () => ({ useLibrary: useLibraryMock }));
vi.mock('../../../src/features/search/hooks/use-search.js', () => ({ useSearch: useSearchMock }));
vi.mock('../../../src/features/search/hooks/use-discover.js', () => ({
  useTrending: useTrendingMock,
  useRecommendations: useRecommendationsMock,
}));

vi.mock('../../../src/features/favorites/hooks/use-favorites.js', () => ({
  useFavorites: () => ({
    data: { items: [{ id: 'fav', mediaType: 'movie', title: 'Favorite movie', tmdbId: 77, posterPath: null }] },
    isPending: false,
    isError: false,
  }),
}));

import { CatalogPage, MediaLibraryPage } from '../../../src/features/library/MediaLibraryPage.js';

function withClient(node: ReactNode): JSX.Element {
  return <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>;
}

const showItem: LibraryItem = {
  trackedItemId: 't-show-1',
  mediaType: 'show',
  tmdbId: 100,
  title: 'My Tracked Show',
  posterPath: null,
  status: TrackStatus.WATCHING,
  effectiveStatus: TrackStatus.WATCHING,
  rating: 8,
  progress: { mediaType: 'show', watchedEpisodes: 4, totalEpisodes: 10, percent: 40 },
  updatedAt: new Date('2026-01-01').toISOString(),
};

function libraryResponse(items: LibraryItem[]): LibraryResponse {
  return { page: 1, pageSize: 20, totalItems: items.length, totalPages: 1, items };
}

function hit(overrides: Partial<MediaSearchResult>): MediaSearchResult {
  return { tmdbId: 1, title: 'X', originalTitle: null, year: 2020, posterPath: null, mediaType: MediaType.SHOW, ...overrides };
}
function searchResult(results: MediaSearchResult[]): SearchCatalogResult {
  return { page: 1, totalPages: 1, totalResults: results.length, results };
}

const emptyQuery: QueryLike<SearchCatalogResult> = { data: undefined, isPending: false, isError: false };

describe('MediaLibraryPage', () => {
  afterEach(() => vi.clearAllMocks());

  function primeDefaults(): void {
    useSearchMock.mockReturnValue(emptyQuery);
    useTrendingMock.mockReturnValue(emptyQuery);
    useRecommendationsMock.mockReturnValue(emptyQuery);
  }

  it('keeps untracked favorites accessible in the same library with shared filters', async () => {
    primeDefaults();
    const user = userEvent.setup();
    useLibraryMock.mockReturnValue({ data: libraryResponse([showItem]), isPending: false, isError: false });
    render(withClient(<MediaLibraryPage />));
    await user.click(screen.getByRole('button', { name: i18n.t('nav.favorites') }));
    expect(screen.getByText('Favorite movie')).toBeInTheDocument();
    expect(screen.queryByText('My Tracked Show')).toBeNull();
    await user.click(screen.getByRole('button', { name: i18n.t('media.filter.shows') }));
    expect(screen.queryByText('Favorite movie')).toBeNull();
    await user.click(screen.getByRole('button', { name: i18n.t('media.following') }));
    expect(screen.getByText('My Tracked Show')).toBeInTheDocument();
  });

  it('searches the full catalog independently of tracking', () => {
    useSearchMock.mockReturnValue({
      data: searchResult([hit({ tmdbId: 100, title: 'My Tracked Show' })]), isPending: false, isError: false,
    });
    render(withClient(<CatalogPage initialQuery="Show" initialType="show" />));
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(screen.getByText('My Tracked Show')).toBeInTheDocument();
    expect(useSearchMock).toHaveBeenCalledWith({ query: 'Show', type: 'show', page: 1 });
    expect(useLibraryMock).not.toHaveBeenCalled();
  });

  it('renders the media-type facets and my library section', () => {
    primeDefaults();
    useLibraryMock.mockReturnValue({ data: libraryResponse([showItem]), isPending: false, isError: false });

    render(withClient(<MediaLibraryPage />));

    expect(screen.getByRole('button', { name: i18n.t('media.filter.all') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('media.filter.shows') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('media.filter.movies') })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: new RegExp(i18n.t('media.mineHeading')) })).toBeInTheDocument();
    expect(screen.getByText('My Tracked Show')).toBeInTheDocument();
    // The card shows a media-type chip ("Série") for at-a-glance recognition.
    expect(screen.getByText(i18n.t('media.type.show'))).toBeInTheDocument();
  });

  it('shows mine first then a "discover elsewhere" section excluding already-tracked results when searching', async () => {
    primeDefaults();
    useLibraryMock.mockReturnValue({ data: libraryResponse([showItem]), isPending: false, isError: false });
    // Catalog returns the tracked show (tmdb 100, excluded) + a new movie (tmdb 200, kept).
    useSearchMock.mockReturnValue({
      data: searchResult([
        hit({ tmdbId: 100, title: 'My Tracked Show', mediaType: MediaType.SHOW }),
        hit({ tmdbId: 200, title: 'A New Movie', mediaType: MediaType.MOVIE, year: 2024 }),
      ]),
      isPending: false,
      isError: false,
    });
    const user = userEvent.setup();

    render(withClient(<MediaLibraryPage />));
    await user.type(screen.getByLabelText(i18n.t('media.searchLabel')), 'show');

    // Discover heading appears once a query is active.
    await waitFor(() => expect(screen.getByRole('heading', { name: i18n.t('media.discoverHeading') })).toBeInTheDocument());

    const discover = screen.getByRole('heading', { name: i18n.t('media.discoverHeading') }).closest('section') as HTMLElement;
    // The new movie is offered...
    expect(within(discover).getByText('A New Movie')).toBeInTheDocument();
    // ...but the already-tracked show is not duplicated into "discover".
    expect(within(discover).queryByText('My Tracked Show')).not.toBeInTheDocument();
  });

  it('shows a spinner while the library is pending', () => {
    primeDefaults();
    useLibraryMock.mockReturnValue({ data: undefined, isPending: true, isError: false });

    render(withClient(<MediaLibraryPage />));
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});

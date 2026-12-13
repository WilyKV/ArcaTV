/**
 * RED phase — E1 tranche 2 (Module C, front, page d'accueil « Séance »).
 *
 * Production code under test does not exist yet:
 *   - src/features/home/HomePage.tsx (new; composes a hero block + three
 *     `MediaCarousel` sections, reusing `useLibrary`/`useFavorites` and the
 *     `Spinner`/`ErrorBanner`/`EmptyState` building blocks — none of these
 *     dependencies are new, only HomePage itself)
 *   - the `home.shows` / `home.favoriteShows` / `home.movies` / `home.seeMore`
 *     / `home.emptyTitle` / `home.emptyDescription` i18n keys (the existing
 *     `home.title` / `home.subtitle` / `home.status` keys belong to the
 *     unrelated, unrouted legacy `src/pages/HomePage.tsx` health-check
 *     screen and are left untouched by this spec; `home.title` is reused
 *     here for the new page's own heading — see the report for the
 *     rationale)
 *
 * Mocking strategy: mock `useLibrary` and `useFavorites` directly, one level
 * above network/query-cache concerns, mirroring
 * tests/features/library/library-page.spec.tsx and
 * tests/features/favorites/favorites-page.spec.tsx. `useLibrary` is called
 * TWICE by HomePage (once with `mediaType: 'show'`, once with
 * `mediaType: 'movie'`) so the mock's return value is switched based on the
 * `mediaType` param it was invoked with via `mockImplementation`.
 *
 * Design decisions made by these tests (documented for the developer):
 *   - The hero shows the FIRST item of the `useLibrary({ mediaType: 'show' })`
 *     result whose `effectiveStatus === 'WATCHING'`; that same item is still
 *     expected to also appear in the "Séries" carousel below it (no
 *     de-duplication) — both a hero and a carousel entry exist
 *     simultaneously for that item.
 *   - The hero is rendered as a single `<a href="/shows/:tmdbId">` wrapping
 *     the poster image (`alt` = title), the title text and a
 *     `role="progressbar"` element — and this `<a>` must NOT be nested
 *     inside any `role="listitem"` container. This is how the tests tell the
 *     hero link apart from the carousel's own link to the same show.
 *   - When there is no show with `effectiveStatus === 'WATCHING'`, no hero
 *     is rendered at all (no fallback content).
 *   - When the library (shows + movies) AND the favorites are all empty, the
 *     three carousel sections are replaced by a single `EmptyState` inviting
 *     the user to import their data (`href="/import"`) or search
 *     (`href="/search"`) — the carousel headings must not be present in that
 *     case.
 *   - Each carousel is passed a `seeMoreLabel={t('home.seeMore')}`, so the
 *     three "see more" links share the same accessible name; tests
 *     disambiguate them by scoping queries with `within()` to each section
 *     (found via its heading's closest `<section>`).
 *
 * IMPORTANT: RouterProvider resolves the initial route asynchronously, so
 * the first DOM query in every test uses `findBy*`/`waitFor`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type FavoriteResponse, type ListFavoritesResponse, type LibraryItem, type LibraryResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface UseLibraryParams {
  readonly status?: TrackStatus;
  readonly page?: number;
  readonly search?: string;
  readonly mediaType?: 'show' | 'movie';
  readonly ratingMin?: number;
  readonly sort?: 'title' | 'rating' | 'progress' | 'updatedAt' | 'addedAt';
  readonly order?: 'asc' | 'desc';
}

interface UseLibraryResult {
  readonly data: LibraryResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseFavoritesResult {
  readonly data: ListFavoritesResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

const useLibraryMock = vi.hoisted(() => vi.fn<(params: UseLibraryParams) => UseLibraryResult>());
const useFavoritesMock = vi.hoisted(() => vi.fn<() => UseFavoritesResult>());

vi.mock('../../../src/features/library/hooks/use-library.js', () => ({
  useLibrary: useLibraryMock,
}));

vi.mock('../../../src/features/favorites/hooks/use-favorites.js', () => ({
  useFavorites: useFavoritesMock,
}));

// Imported after the mocks above so HomePage resolves the mocked hooks.
import { HomePage } from '../../../src/features/home/HomePage.js';

function createTestRouter(): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/home', component: HomePage });
  const routeTree = rootRoute.addChildren([homeRoute]);
  const history = createMemoryHistory({ initialEntries: ['/home'] });
  return createRouter({ routeTree, history });
}

function renderHomePage(): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createTestRouter();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function libraryResponseWith(items: LibraryItem[]): LibraryResponse {
  return { page: 1, pageSize: 20, totalItems: items.length, totalPages: 1, items };
}

function pendingLibraryState(): UseLibraryResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successLibraryState(items: LibraryItem[]): UseLibraryResult {
  return { data: libraryResponseWith(items), isPending: false, isError: false, error: null };
}

function errorLibraryState(): UseLibraryResult {
  return { data: undefined, isPending: false, isError: true, error: new Error('boom') };
}

function pendingFavoritesState(): UseFavoritesResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successFavoritesState(items: FavoriteResponse[]): UseFavoritesResult {
  return { data: { items }, isPending: false, isError: false, error: null };
}

/** Wires the two-call useLibrary mock: show params → showsState, movie params → moviesState. */
function setLibraryMock(showsState: UseLibraryResult, moviesState: UseLibraryResult): void {
  useLibraryMock.mockImplementation((params) => (params.mediaType === 'movie' ? moviesState : showsState));
}

const showWatching: LibraryItem = {
  trackedItemId: '11111111-1111-4111-8111-111111111111',
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Show One (Watching)',
  posterPath: '/show-one.jpg',
  status: TrackStatus.WATCHING,
  effectiveStatus: TrackStatus.WATCHING,
  rating: null,
  progress: { mediaType: 'show', watchedEpisodes: 6, totalEpisodes: 10, percent: 60 },
  updatedAt: new Date().toISOString(),
};

const showWatchingSecond: LibraryItem = {
  trackedItemId: '77777777-7777-4777-8777-777777777777',
  mediaType: 'show',
  tmdbId: 1500,
  title: 'Show Three (Watching)',
  posterPath: '/show-three.jpg',
  status: TrackStatus.WATCHING,
  effectiveStatus: TrackStatus.WATCHING,
  rating: null,
  progress: { mediaType: 'show', watchedEpisodes: 2, totalEpisodes: 12, percent: 17 },
  updatedAt: new Date().toISOString(),
};

const showPlanned: LibraryItem = {
  trackedItemId: '22222222-2222-4222-8222-222222222222',
  mediaType: 'show',
  tmdbId: 2000,
  title: 'Show Two (Planned)',
  posterPath: null,
  status: TrackStatus.PLANNED,
  effectiveStatus: TrackStatus.PLANNED,
  rating: null,
  progress: { mediaType: 'show', watchedEpisodes: 0, totalEpisodes: 8, percent: 0 },
  updatedAt: new Date().toISOString(),
};

const movieOne: LibraryItem = {
  trackedItemId: '33333333-3333-4333-8333-333333333333',
  mediaType: 'movie',
  tmdbId: 603,
  title: 'Movie One',
  posterPath: '/movie-one.jpg',
  status: TrackStatus.COMPLETED,
  effectiveStatus: TrackStatus.COMPLETED,
  rating: null,
  progress: { mediaType: 'movie', status: TrackStatus.COMPLETED },
  updatedAt: new Date().toISOString(),
};

const movieTwo: LibraryItem = {
  trackedItemId: '44444444-4444-4444-8444-444444444444',
  mediaType: 'movie',
  tmdbId: 604,
  title: 'Movie Two',
  posterPath: null,
  status: TrackStatus.PLANNED,
  effectiveStatus: TrackStatus.PLANNED,
  rating: null,
  progress: { mediaType: 'movie', status: TrackStatus.PLANNED },
  updatedAt: new Date().toISOString(),
};

const favoriteShow: FavoriteResponse = {
  id: '55555555-5555-4555-8555-555555555555',
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Favorite Show',
  posterPath: '/favorite-show.jpg',
  createdAt: new Date().toISOString(),
};

const favoriteMovie: FavoriteResponse = {
  id: '66666666-6666-4666-8666-666666666666',
  mediaType: 'movie',
  tmdbId: 605,
  title: 'Favorite Movie',
  posterPath: null,
  createdAt: new Date().toISOString(),
};

describe('HomePage', () => {
  beforeEach(() => {
    // Mark the welcome/onboarding as already seen so these tests exercise the
    // normal home (carousels / empty state), not the first-connection panel.
    localStorage.setItem('arcatv:welcome-seen', '1');
  });
  afterEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('loading state', () => {
    it('should show a spinner while the shows, movies and favorites queries are all pending', async () => {
      // Arrange
      setLibraryMock(pendingLibraryState(), pendingLibraryState());
      useFavoritesMock.mockReturnValue(pendingFavoritesState());

      // Act
      renderHomePage();

      // Assert
      expect(await screen.findByRole('status')).toBeInTheDocument();
    });

    it('should show a spinner when only the favorites query is still pending', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showWatching]), successLibraryState([movieOne]));
      useFavoritesMock.mockReturnValue(pendingFavoritesState());

      // Act
      renderHomePage();

      // Assert
      expect(await screen.findByRole('status')).toBeInTheDocument();
    });
  });

  describe('error state', () => {
    it('should render an ErrorBanner when the shows query fails', async () => {
      // Arrange
      setLibraryMock(errorLibraryState(), successLibraryState([movieOne]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      expect(await screen.findByRole('alert')).toBeInTheDocument();
    });
  });

  describe('empty state', () => {
    it('should render the WelcomePanel inviting to import or search when the library and favorites are all empty', async () => {
      // Arrange
      setLibraryMock(successLibraryState([]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert: the welcome/onboarding panel doubles as the empty state.
      expect(await screen.findByText(i18n.t('home.welcome.title'))).toBeInTheDocument();
      await waitFor(() => {
        const links = screen.getAllByRole('link');
        expect(links.some((link) => link.getAttribute('href') === '/import')).toBe(true);
        expect(links.some((link) => link.getAttribute('href') === '/search')).toBe(true);
      });
      expect(screen.queryByRole('heading', { name: i18n.t('home.shows') })).not.toBeInTheDocument();
    });

    it('should not render the EmptyState when the library has at least one item, even if favorites are empty', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showWatching]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      await screen.findByRole('heading', { name: i18n.t('home.shows') });
      expect(screen.queryByText(i18n.t('home.emptyTitle'))).not.toBeInTheDocument();
    });
  });

  describe('useLibrary invocation', () => {
    it('should call useLibrary once with mediaType "show" and once with mediaType "movie"', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showWatching]), successLibraryState([movieOne]));
      useFavoritesMock.mockReturnValue(successFavoritesState([favoriteShow]));

      // Act
      renderHomePage();

      // Assert
      await waitFor(() => expect(useLibraryMock).toHaveBeenCalledTimes(2));
      const calledMediaTypes = useLibraryMock.mock.calls.map((call) => call[0].mediaType);
      expect(calledMediaTypes).toEqual(expect.arrayContaining(['show', 'movie']));
    });
  });

  describe('"Séries" carousel', () => {
    it('should render one item per show in the library', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showWatching, showPlanned]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.shows') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      expect(within(section!).getAllByRole('listitem')).toHaveLength(2);
    });

    it('should map a show item to a carousel entry with the show detail href, its poster and a progress bar', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showWatching]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.shows') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      const link = within(section!).getByRole('link', { name: /Show One \(Watching\)/ });
      expect(link).toHaveAttribute('href', '/shows/1399');
      expect(within(section!).getByAltText('Show One (Watching)')).toHaveAttribute(
        'src',
        expect.stringContaining('/show-one.jpg'),
      );
      expect(within(section!).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    });

    it('should render a "see more" link to /library', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showWatching]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.shows') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      const seeMoreLink = within(section!).getByRole('link', { name: i18n.t('home.seeMore') });
      expect(seeMoreLink).toHaveAttribute('href', '/library');
    });
  });

  describe('"Films" carousel', () => {
    it('should render one item per movie in the library, without any progress bar', async () => {
      // Arrange
      setLibraryMock(successLibraryState([]), successLibraryState([movieOne, movieTwo]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.movies') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      expect(within(section!).getAllByRole('listitem')).toHaveLength(2);
      expect(within(section!).queryByRole('progressbar')).not.toBeInTheDocument();
    });

    it('should map a movie item to a carousel entry with the movie detail href', async () => {
      // Arrange
      setLibraryMock(successLibraryState([]), successLibraryState([movieOne]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.movies') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      const link = within(section!).getByRole('link', { name: /Movie One/ });
      expect(link).toHaveAttribute('href', '/movies/603');
    });

    it('should render a "see more" link to /library', async () => {
      // Arrange
      setLibraryMock(successLibraryState([]), successLibraryState([movieOne]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.movies') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      const seeMoreLink = within(section!).getByRole('link', { name: i18n.t('home.seeMore') });
      expect(seeMoreLink).toHaveAttribute('href', '/library');
    });
  });

  describe('"Séries préférées" carousel', () => {
    it('should render one item per favorite, without any progress bar', async () => {
      // Arrange
      setLibraryMock(successLibraryState([]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([favoriteShow, favoriteMovie]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.favoriteShows') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      expect(within(section!).getAllByRole('listitem')).toHaveLength(2);
      expect(within(section!).queryByRole('progressbar')).not.toBeInTheDocument();
    });

    it('should map a favorite show to a carousel entry with the show detail href', async () => {
      // Arrange
      setLibraryMock(successLibraryState([]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([favoriteShow]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.favoriteShows') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      const link = within(section!).getByRole('link', { name: /Favorite Show/ });
      expect(link).toHaveAttribute('href', '/shows/1399');
    });

    it('should render a favorite movie with the movie detail href', async () => {
      // Arrange
      setLibraryMock(successLibraryState([]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([favoriteMovie]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.favoriteShows') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      const link = within(section!).getByRole('link', { name: /Favorite Movie/ });
      expect(link).toHaveAttribute('href', '/movies/605');
    });

    it('should render a "see more" link to /favorites', async () => {
      // Arrange
      setLibraryMock(successLibraryState([]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([favoriteShow]));

      // Act
      renderHomePage();

      // Assert
      const heading = await screen.findByRole('heading', { name: i18n.t('home.favoriteShows') });
      const section = heading.closest('section');
      expect(section).not.toBeNull();
      const seeMoreLink = within(section!).getByRole('link', { name: i18n.t('home.seeMore') });
      expect(seeMoreLink).toHaveAttribute('href', '/favorites');
    });
  });

  describe('hero', () => {
    it('should render a hero for the first WATCHING show, with poster, title, progress and a link to its detail page', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showPlanned, showWatching]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      const links = await screen.findAllByRole('link', { name: /Show One \(Watching\)/ });
      // One link lives inside the "Séries" carousel (role="listitem"); the
      // hero's own link must not be nested inside any listitem.
      expect(links.length).toBeGreaterThanOrEqual(2);
      const heroLink = links.find((link) => link.closest('[role="listitem"]') === null);
      expect(heroLink).toBeDefined();
      expect(heroLink!).toHaveAttribute('href', '/shows/1399');
      expect(within(heroLink!).getByAltText('Show One (Watching)')).toHaveAttribute(
        'src',
        expect.stringContaining('/show-one.jpg'),
      );
      expect(within(heroLink!).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    });

    it('should not render a hero when no show has effectiveStatus WATCHING', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showPlanned]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      await screen.findByRole('heading', { name: i18n.t('home.shows') });
      const links = screen.getAllByRole('link', { name: /Show Two \(Planned\)/ });
      // Only the carousel entry should exist — no separate, non-listitem hero link.
      expect(links).toHaveLength(1);
      expect(links[0]!.closest('[role="listitem"]')).not.toBeNull();
    });

    it('should pick the first WATCHING show as hero when several are in progress', async () => {
      // Arrange
      setLibraryMock(successLibraryState([showWatching, showWatchingSecond]), successLibraryState([]));
      useFavoritesMock.mockReturnValue(successFavoritesState([]));

      // Act
      renderHomePage();

      // Assert
      const firstShowLinks = await screen.findAllByRole('link', { name: /Show One \(Watching\)/ });
      const firstHeroLink = firstShowLinks.find((link) => link.closest('[role="listitem"]') === null);
      expect(firstHeroLink).toBeDefined();

      const secondShowLinks = screen.getAllByRole('link', { name: /Show Three \(Watching\)/ });
      // The second WATCHING show only appears in the carousel, not as a hero.
      expect(secondShowLinks).toHaveLength(1);
      expect(secondShowLinks[0]!.closest('[role="listitem"]')).not.toBeNull();
    });
  });
});

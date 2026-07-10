/**
 * RED phase — T6a (Module C, front, FAVORIS — page /favorites).
 *
 * Production code under test does not exist yet:
 *   - src/features/favorites/FavoritesPage.tsx
 *
 * Mocking strategy: mock `useFavorites` directly (one level above the
 * network/query-cache concerns already covered by
 * tests/features/favorites/use-favorites.spec.tsx) — mirrors
 * tests/features/library/library-page.spec.tsx.
 *
 * i18n keys expected (developer-added):
 *   favorites.title            — page heading
 *   favorites.emptyTitle       — EmptyState title when there are no favorites
 *   favorites.emptyDescription — EmptyState description
 *   favorites.emptyCta         — EmptyState CTA label, links to /search
 *
 * Route mounting: a local TanStack memory router with its own `/favorites`
 * route plus a `/search` stub (not importing src/router.tsx), same
 * "page-local router" convention as library-page.spec.tsx.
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
import { render, screen, waitFor } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FavoriteResponse, ListFavoritesResponse } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';

interface UseFavoritesResult {
  readonly data: ListFavoritesResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

const useFavoritesMock = vi.hoisted(() => vi.fn<() => UseFavoritesResult>());

vi.mock('../../../src/features/favorites/hooks/use-favorites.js', () => ({
  useFavorites: useFavoritesMock,
}));

// Imported after the mock above so FavoritesPage resolves the mocked useFavorites.
import { FavoritesPage } from '../../../src/features/favorites/FavoritesPage.js';

function SearchStub(): JSX.Element {
  return <div>search page stub</div>;
}

function createTestRouter(): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const favoritesRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/favorites',
    component: FavoritesPage,
  });
  const searchRoute = createRoute({ getParentRoute: () => rootRoute, path: '/search', component: SearchStub });
  const routeTree = rootRoute.addChildren([favoritesRoute, searchRoute]);
  const history = createMemoryHistory({ initialEntries: ['/favorites'] });
  return createRouter({ routeTree, history });
}

function renderFavoritesPage(): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createTestRouter();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const showFavorite: FavoriteResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Game of Thrones',
  posterPath: '/poster.jpg',
  createdAt: new Date().toISOString(),
};

const movieFavorite: FavoriteResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  mediaType: 'movie',
  tmdbId: 603,
  title: 'The Matrix',
  posterPath: null,
  createdAt: new Date().toISOString(),
};

function pendingState(): UseFavoritesResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successState(items: FavoriteResponse[]): UseFavoritesResult {
  return { data: { items }, isPending: false, isError: false, error: null };
}

function errorState(): UseFavoritesResult {
  return { data: undefined, isPending: false, isError: true, error: new Error('boom') };
}

describe('FavoritesPage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render the page title', async () => {
    useFavoritesMock.mockReturnValue(successState([]));

    renderFavoritesPage();

    expect(await screen.findByText(i18n.t('favorites.title'))).toBeInTheDocument();
  });

  it('should show a spinner while the favorites query is pending', async () => {
    useFavoritesMock.mockReturnValue(pendingState());

    renderFavoritesPage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render an ErrorBanner when the query fails', async () => {
    useFavoritesMock.mockReturnValue(errorState());

    renderFavoritesPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('should render an EmptyState with a call to action linking to /search when there are no favorites', async () => {
    useFavoritesMock.mockReturnValue(successState([]));

    renderFavoritesPage();

    expect(await screen.findByText(i18n.t('favorites.emptyTitle'))).toBeInTheDocument();
    await waitFor(() => {
      const links = screen.getAllByRole('link');
      expect(links.some((link) => link.getAttribute('href') === '/search')).toBe(true);
    });
  });

  it('should render a card with the title for each favorite', async () => {
    useFavoritesMock.mockReturnValue(successState([showFavorite, movieFavorite]));

    renderFavoritesPage();

    expect(await screen.findByText('Game of Thrones')).toBeInTheDocument();
    expect(screen.getByText('The Matrix')).toBeInTheDocument();
  });

  it('should render a link to the show detail route for a show favorite', async () => {
    useFavoritesMock.mockReturnValue(successState([showFavorite]));

    renderFavoritesPage();

    const link = await screen.findByRole('link', { name: /Game of Thrones/ });
    expect(link).toHaveAttribute('href', '/shows/1399');
  });

  it('should render a link to the movie detail route for a movie favorite', async () => {
    useFavoritesMock.mockReturnValue(successState([movieFavorite]));

    renderFavoritesPage();

    const link = await screen.findByRole('link', { name: /The Matrix/ });
    expect(link).toHaveAttribute('href', '/movies/603');
  });

  it('should render the poster image with the favorite title as alt text', async () => {
    useFavoritesMock.mockReturnValue(successState([showFavorite]));

    renderFavoritesPage();

    await screen.findByText('Game of Thrones');
    expect(screen.getByAltText('Game of Thrones')).toHaveAttribute('src', expect.stringContaining('/poster.jpg'));
  });
});

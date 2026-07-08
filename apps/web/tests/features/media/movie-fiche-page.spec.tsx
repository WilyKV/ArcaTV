/**
 * RED phase — T4b (Module C, front, fiches média + ajout au suivi).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/MovieFichePage.tsx
 *   - src/features/media/hooks/{use-movie,use-add-tracked-item}.ts (mocked
 *     below — see use-movie.spec.tsx / use-add-tracked-item.spec.tsx for
 *     their own isolated coverage)
 *   - the following i18n keys (developer-added, copy not fixed by these
 *     tests):
 *       media.notFound            — shown in the ErrorBanner on a 404
 *       media.addToLibrary         — the button's accessible name
 *       media.addedToLibrary       — the post-success confirmation text
 *       media.tmdbAttribution      — footer attribution text
 *       errors.generic              (already exists) — non-404 error banner
 *
 * Mocking strategy: mock `useMovie` and `useAddTrackedItem` directly, same
 * rationale as show-fiche-page.spec.tsx (see that file's header comment).
 * MovieFichePage is the analogous page for movies: same three query states,
 * same add-to-library button wiring, but no seasons/episodes section and
 * `releaseDate` instead of `firstAirDate`.
 *
 * Route mounting: a local TanStack memory router with its own
 * `/movies/$tmdbId` route (not importing src/router.tsx), same convention as
 * show-fiche-page.spec.tsx / library-page.spec.tsx.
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
import userEvent from '@testing-library/user-event';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProblemDetails, type MovieAggregate } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
import { ApiError } from '../../../src/lib/api/errors.js';

interface UseMovieResult {
  readonly data: MovieAggregate | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface AddTrackedItemMutationInput {
  readonly tmdbId: number;
  readonly mediaType: 'show' | 'movie';
}

interface UseAddTrackedItemResult {
  readonly mutate: (input: AddTrackedItemMutationInput) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly isSuccess: boolean;
}

const useMovieMock = vi.hoisted(() => vi.fn<(tmdbId: number) => UseMovieResult>());
const useAddTrackedItemMock = vi.hoisted(() => vi.fn<() => UseAddTrackedItemResult>());

vi.mock('../../../src/features/media/hooks/use-movie.js', () => ({ useMovie: useMovieMock }));
vi.mock('../../../src/features/media/hooks/use-add-tracked-item.js', () => ({
  useAddTrackedItem: useAddTrackedItemMock,
}));

// Imported after the mocks above so MovieFichePage resolves the mocked hooks.
import { MovieFichePage } from '../../../src/features/media/MovieFichePage.js';

function createTestRouter(initialPath: string): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const movieRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/movies/$tmdbId',
    component: MovieFichePage,
  });
  const routeTree = rootRoute.addChildren([movieRoute]);
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  return createRouter({ routeTree, history });
}

function renderMovieFichePage(tmdbId = 603): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createTestRouter(`/movies/${tmdbId}`);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const sampleMovie: MovieAggregate = {
  movie: {
    tmdbId: 603,
    imdbId: 'tt0133093',
    title: 'The Matrix',
    originalTitle: 'The Matrix',
    overview: 'A computer hacker learns from mysterious rebels about the true nature of his reality.',
    posterPath: '/matrix-poster.jpg',
    releaseDate: '1999-03-30',
    runtimeMinutes: 136,
  },
};

function pendingState(): UseMovieResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successState(movie: MovieAggregate): UseMovieResult {
  return { data: movie, isPending: false, isError: false, error: null };
}

function notFoundErrorState(): UseMovieResult {
  return {
    data: undefined,
    isPending: false,
    isError: true,
    error: new ApiError(createProblemDetails({ title: 'Not Found', status: 404, code: 'MEDIA_NOT_FOUND' })),
  };
}

function genericErrorState(): UseMovieResult {
  return {
    data: undefined,
    isPending: false,
    isError: true,
    error: new ApiError(createProblemDetails({ title: 'Internal Server Error', status: 500 })),
  };
}

function idleMutation(mutate: (input: AddTrackedItemMutationInput) => void = vi.fn()): UseAddTrackedItemResult {
  return { mutate, isPending: false, isError: false, isSuccess: false };
}

describe('MovieFichePage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should read the tmdbId route param as a number and pass it to useMovie', async () => {
    useMovieMock.mockReturnValue(pendingState());
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage(603);

    await waitFor(() => expect(useMovieMock).toHaveBeenCalledWith(603));
  });

  it('should show a spinner while the movie query is pending', async () => {
    useMovieMock.mockReturnValue(pendingState());
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render the "not found" ErrorBanner message when the movie query fails with a 404 MEDIA_NOT_FOUND', async () => {
    useMovieMock.mockReturnValue(notFoundErrorState());
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(i18n.t('media.notFound'));
  });

  it('should render the generic error message for a non-404 failure', async () => {
    useMovieMock.mockReturnValue(genericErrorState());
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(i18n.t('errors.generic'));
  });

  it('should render the movie title, overview, poster and release year on success', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    expect(await screen.findByText('The Matrix')).toBeInTheDocument();
    expect(screen.getByText(/A computer hacker learns from mysterious rebels/)).toBeInTheDocument();
    expect(screen.getByAltText('The Matrix')).toHaveAttribute('src', expect.stringContaining('/matrix-poster.jpg'));
    expect(screen.getByText('1999')).toBeInTheDocument();
  });

  it('should not render any season/episode listing', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    await screen.findByText('The Matrix');
    expect(screen.queryByText(i18n.t('media.season', { number: 1 }))).not.toBeInTheDocument();
  });

  it('should render the TMDB attribution footer', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    expect(await screen.findByText(i18n.t('media.tmdbAttribution'))).toBeInTheDocument();
  });

  it('should render an "add to library" button with the i18n label', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    expect(await screen.findByRole('button', { name: i18n.t('media.addToLibrary') })).toBeInTheDocument();
  });

  it('should call mutate with the tmdbId and mediaType "movie" when the add-to-library button is clicked', async () => {
    const mutate = vi.fn();
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation(mutate));
    const user = userEvent.setup();

    renderMovieFichePage(603);

    await user.click(await screen.findByRole('button', { name: i18n.t('media.addToLibrary') }));

    expect(mutate).toHaveBeenCalledWith({ tmdbId: 603, mediaType: 'movie' });
  });

  it('should show the add-to-library button as loading (aria-busy, disabled) while the mutation is pending', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue({ mutate: vi.fn(), isPending: true, isError: false, isSuccess: false });

    renderMovieFichePage();

    const button = await screen.findByRole('button', { name: i18n.t('media.addToLibrary') });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
  });

  it('should show an accessible confirmation once the item has been added', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: false, isSuccess: true });

    renderMovieFichePage();

    const confirmation = await screen.findByRole('status', { name: i18n.t('media.addedToLibrary') });
    expect(confirmation).toBeInTheDocument();
  });

  it('should show an error message when the add-to-library mutation fails', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: true, isSuccess: false });

    renderMovieFichePage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

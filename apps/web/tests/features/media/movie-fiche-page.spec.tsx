/**
 * RED phase — T4b (Module C, front, fiches média + ajout au suivi), EXTENDED
 * in T5b (Module C, front, progression + marquage — intégration dans les
 * fiches média), EXTENDED AGAIN in E5 tranche 2 (Module C, front, "Où
 * regarder" — intégration de WhereToWatch dans la fiche).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/MovieFichePage.tsx
 *   - src/features/media/hooks/{use-movie,use-add-tracked-item}.ts (mocked
 *     below — see use-movie.spec.tsx / use-add-tracked-item.spec.tsx for
 *     their own isolated coverage)
 *   - src/features/tracking/hooks/use-tracked-item.ts (T5a, already
 *     RED-then-Green'd on its own — see
 *     tests/features/tracking/use-tracked-item.spec.tsx — mocked below one
 *     level above its own TanStack Query wiring)
 *   - src/features/media/hooks/use-watch-providers.ts (useWatchProviders —
 *     E5 tranche 2, see use-watch-providers.spec.tsx for its own isolated
 *     coverage) — mocked below, same rationale as the other hooks
 *   - src/features/media/components/WhereToWatch.tsx (E5 tranche 2 — see
 *     where-to-watch.spec.tsx for its own isolated coverage). MovieFichePage
 *     does not call useWatchProviders nor render WhereToWatch at all yet; it
 *     is rendered for real here (not mocked), fed by the mocked hook.
 *   - the following i18n keys (developer-added, copy not fixed by these
 *     tests):
 *       media.notFound            — shown in the ErrorBanner on a 404
 *       media.addToLibrary         — the button's accessible name
 *       media.addedToLibrary       — the post-success confirmation text
 *       media.tmdbAttribution      — footer attribution text
 *       tracking.inLibrary          — the "already tracked" indicator's text
 *                                     (shown INSTEAD OF the add-to-library
 *                                     button; movies never get episode/season
 *                                     marking, so this is the only tracking
 *                                     UI a movie fiche needs)
 *       errors.generic              (already exists) — non-404 error banner
 *
 * Mocking strategy: mock `useMovie`, `useAddTrackedItem` and
 * `useTrackedItemByTmdb` directly, same rationale as
 * show-fiche-page.spec.tsx (see that file's header comment). MovieFichePage
 * is the analogous page for movies: same three query states, same
 * add-to-library button wiring when NOT tracked, but no seasons/episodes
 * section, `releaseDate` instead of `firstAirDate`, and — new in T5b — no
 * progress bar / next-episode panel / season marking either (movies have no
 * episodes): only a simple "already in your library" indicator replaces the
 * add-to-library button once tracked.
 *
 * A `beforeEach` defaults `useTrackedItemByTmdb` to the NOT-tracked state so
 * every pre-existing T4b test below (none of which are about tracking) keeps
 * passing unchanged once MovieFichePage calls this hook unconditionally.
 * Only the "when the item is already tracked" describe block further down
 * overrides that default.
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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createProblemDetails,
  TrackStatus,
  type LibraryItem,
  type MovieAggregate,
  type WatchProvidersResponse,
} from '@arcatv/shared';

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

interface UseTrackedItemByTmdbResult {
  readonly data: LibraryItem | null | undefined;
  readonly isPending: boolean;
  readonly isSuccess: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseWatchProvidersResult {
  readonly data: WatchProvidersResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

const useMovieMock = vi.hoisted(() => vi.fn<(tmdbId: number) => UseMovieResult>());
const useAddTrackedItemMock = vi.hoisted(() => vi.fn<() => UseAddTrackedItemResult>());
const useTrackedItemByTmdbMock = vi.hoisted(() =>
  vi.fn<(tmdbId: number, mediaType: 'show' | 'movie') => UseTrackedItemByTmdbResult>(),
);
const useWatchProvidersMock = vi.hoisted(() =>
  vi.fn<(mediaType: 'show' | 'movie', tmdbId: number | undefined, region?: string) => UseWatchProvidersResult>(),
);

vi.mock('../../../src/features/media/hooks/use-movie.js', () => ({ useMovie: useMovieMock }));
vi.mock('../../../src/features/media/hooks/use-add-tracked-item.js', () => ({
  useAddTrackedItem: useAddTrackedItemMock,
}));
vi.mock('../../../src/features/tracking/hooks/use-tracked-item.js', () => ({
  useTrackedItemByTmdb: useTrackedItemByTmdbMock,
}));
// E5 tranche 2 addition — see the docstring above for why this hook doesn't
// exist in src/ yet.
vi.mock('../../../src/features/media/hooks/use-watch-providers.js', () => ({
  useWatchProviders: useWatchProvidersMock,
}));

// T6a addition: MovieFichePage is expected to render the real FavoriteButton
// (props { tmdbId, mediaType }). Its own behaviour (toggle, mutate wiring,
// busy state) is covered in isolation by
// tests/features/favorites/favorite-button.spec.tsx, so here the component
// is mocked out to a simple stub — this spec only proves MovieFichePage
// renders it (integration), without pulling in useFavoriteByTmdb/
// useAddFavorite/useRemoveFavorite mocking concerns.
vi.mock('../../../src/features/media/components/MediaActionBar.js', () => ({
  MediaActionBar: (): JSX.Element => <div data-testid="media-action-bar" />,
}));

// T6b addition: MovieFichePage is expected to render the real RatingWidget
// (props { targetType, tmdbId }). Its own behaviour (star radios, upsert/
// delete wiring, busy/loading states) is covered in isolation by
// tests/features/ratings/rating-widget.spec.tsx, so here the component is
// mocked out to a simple stub — this spec only proves MovieFichePage renders
// it (integration), without pulling in useRatingByTarget/useUpsertRating/
// useDeleteRating mocking concerns.
vi.mock('../../../src/features/ratings/components/RatingWidget.js', () => ({
  RatingWidget: (): JSX.Element => <div data-testid="rating-widget" />,
}));

// T6c-b addition: MovieFichePage is expected to render the real
// AddToListButton (props { tmdbId, mediaType }). Its own behaviour (list
// select population, busy/success states, mutate wiring) is covered in
// isolation by tests/features/lists/add-to-list-button.spec.tsx, so here the
// component is mocked out to a simple stub — this spec only proves
// MovieFichePage renders it (integration), without pulling in useLists/
// useAddListItem mocking concerns.
vi.mock('../../../src/features/lists/components/AddToListButton.js', () => ({
  AddToListButton: (): JSX.Element => <div data-testid="add-to-list-button" />,
}));

// Comments addition: MovieFichePage renders the real CommentSection (a
// cloud-only feature reading useAuth + comment hooks). Its own behaviour is
// covered in isolation by tests/features/comments/comment-section.spec.tsx, so
// it is stubbed here to keep this spec free of AuthProvider/comment-hook
// mocking concerns.
vi.mock('../../../src/features/comments/components/CommentSection.js', () => ({
  CommentSection: (): JSX.Element => <div data-testid="comment-section" />,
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

// --- T5b defaults for useTrackedItemByTmdb ----------------------------------
//
// Every existing (T4b) test below exercises the NOT-tracked path, so the
// `beforeEach` wires this mock to a benign "not tracked" default. Only the
// "when the item is already tracked" describe block further down overrides
// it with a tracked-state value.

function notTrackedState(): UseTrackedItemByTmdbResult {
  return { data: null, isPending: false, isSuccess: true, isError: false, error: null };
}

function trackedState(item: LibraryItem): UseTrackedItemByTmdbResult {
  return { data: item, isPending: false, isSuccess: true, isError: false, error: null };
}

// --- E5 tranche 2 default for useWatchProviders -----------------------------
//
// A benign "no provider available" default so the pre-existing tests below
// (none of which are about "Où regarder") keep passing unchanged once
// MovieFichePage calls useWatchProviders unconditionally.

function noWatchProviders(): UseWatchProvidersResult {
  return { data: { region: 'FR', link: null, flatrate: [], rent: [], buy: [] }, isPending: false, isError: false };
}

const sampleMovieWatchProviders: WatchProvidersResponse = {
  region: 'FR',
  link: null,
  flatrate: [],
  rent: [{ providerId: 3, name: 'Google Play Movies', logoPath: '/google-play-logo.png' }],
  buy: [],
};

describe('MovieFichePage', () => {
  beforeEach(() => {
    useTrackedItemByTmdbMock.mockReturnValue(notTrackedState());
    useWatchProvidersMock.mockReturnValue(noWatchProviders());
  });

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

  it('should call useWatchProviders with mediaType "movie" and the tmdbId route param', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage(603);

    await waitFor(() => expect(useWatchProvidersMock).toHaveBeenCalledWith('movie', 603));
  });

  it('should render the WhereToWatch section fed by useWatchProviders', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());
    useWatchProvidersMock.mockReturnValue({ data: sampleMovieWatchProviders, isPending: false, isError: false });

    renderMovieFichePage(603);

    expect(await screen.findByText(i18n.t('media.whereToWatch.title'))).toBeInTheDocument();
    expect(screen.getByText('Google Play Movies')).toBeInTheDocument();
  });

  it('should render the MediaActionBar', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    expect(await screen.findByTestId('media-action-bar')).toBeInTheDocument();
  });

  it('should render the RatingWidget', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    expect(await screen.findByTestId('rating-widget')).toBeInTheDocument();
  });

  it('should render the AddToListButton', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage();

    expect(await screen.findByTestId('add-to-list-button')).toBeInTheDocument();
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

  it('should call useTrackedItemByTmdb with the tmdbId route param (not-tracked path)', async () => {
    useMovieMock.mockReturnValue(successState(sampleMovie));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderMovieFichePage(603);

    await waitFor(() => expect(useTrackedItemByTmdbMock).toHaveBeenCalledWith(603, 'movie'));
  });

  describe('when the item is already tracked', () => {
    const trackedItem: LibraryItem = {
      trackedItemId: '66666666-6666-4666-8666-666666666666',
      mediaType: 'movie',
      tmdbId: 603,
      title: 'The Matrix',
      posterPath: '/matrix-poster.jpg',
      status: TrackStatus.COMPLETED,
      // Required LibraryItem field (derived "Terminé" status); mirrors status.
      effectiveStatus: TrackStatus.COMPLETED,
      // Required field of the extended LibraryItem contract (library overhaul
      // v2); neutral default, no test asserts on the rating value.
      rating: null,
      progress: { mediaType: 'movie', status: TrackStatus.COMPLETED },
      updatedAt: new Date().toISOString(),
    };

    beforeEach(() => {
      useMovieMock.mockReturnValue(successState(sampleMovie));
      useAddTrackedItemMock.mockReturnValue(idleMutation());
      useTrackedItemByTmdbMock.mockReturnValue(trackedState(trackedItem));
    });

    it('should render the "in library" indicator instead of the add-to-library button', async () => {
      renderMovieFichePage(603);

      expect(await screen.findByText(i18n.t('tracking.inLibrary'))).toBeInTheDocument();
    });

    it('should NOT render the "add to library" button', async () => {
      renderMovieFichePage(603);

      await screen.findByText('The Matrix');
      expect(screen.queryByRole('button', { name: i18n.t('media.addToLibrary') })).not.toBeInTheDocument();
    });

    it('should not attempt to call the add-to-library mutation', async () => {
      const mutate = vi.fn();
      useAddTrackedItemMock.mockReturnValue(idleMutation(mutate));

      renderMovieFichePage(603);

      await screen.findByText('The Matrix');
      expect(mutate).not.toHaveBeenCalled();
    });
  });
});

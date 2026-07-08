/**
 * RED phase — T4b (Module C, front, fiches média + ajout au suivi).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/ShowFichePage.tsx
 *   - src/features/media/hooks/{use-show,use-add-tracked-item}.ts (mocked
 *     below — see use-show.spec.tsx / use-add-tracked-item.spec.tsx for
 *     their own isolated coverage)
 *   - the following i18n keys (developer-added, copy not fixed by these
 *     tests, only the keys and their interpolation variables):
 *       media.notFound            — shown in the ErrorBanner on a 404
 *       media.season               — interpolated with {{ number }}
 *       media.episodesCount        — interpolated with {{ count }}
 *       media.addToLibrary         — the button's accessible name
 *       media.addedToLibrary       — the post-success confirmation text
 *       media.tmdbAttribution      — footer attribution text
 *       errors.generic              (already exists) — non-404 error banner
 *
 * Mocking strategy: mock `useShow` and `useAddTrackedItem` directly (one
 * level above the network/query-cache concerns already covered by
 * use-show.spec.tsx, use-add-tracked-item.spec.tsx and
 * tests/lib/api/catalog.api.spec.ts / tracking.api.spec.ts) — mirrors
 * tests/features/library/library-page.spec.tsx. This lets each test set
 * `{ data, isPending, isError, error }` / `{ mutate, isPending, isError,
 * isSuccess }` directly without juggling QueryClient/fetch mocking, while
 * still proving ShowFichePage (a) reads the `tmdbId` route param as a
 * number and forwards it to useShow, (b) renders each of the three query
 * states correctly (including the 404-vs-generic error distinction), and
 * (c) wires the "add to library" button to the mutation with the right
 * input and reflects its pending/success/error states.
 *
 * Route mounting: a local TanStack memory router with its own
 * `/shows/$tmdbId` route (not importing src/router.tsx), following the same
 * "page-local router" convention as library-page.spec.tsx / login-page.spec.tsx —
 * independent of when/how router.tsx wires in the real route (the
 * developer's job for this tranche, per the task brief).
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

import { createProblemDetails, type ShowAggregate } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';
import { ApiError } from '../../../src/lib/api/errors.js';

interface UseShowResult {
  readonly data: ShowAggregate | undefined;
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

const useShowMock = vi.hoisted(() => vi.fn<(tmdbId: number) => UseShowResult>());
const useAddTrackedItemMock = vi.hoisted(() => vi.fn<() => UseAddTrackedItemResult>());

vi.mock('../../../src/features/media/hooks/use-show.js', () => ({ useShow: useShowMock }));
vi.mock('../../../src/features/media/hooks/use-add-tracked-item.js', () => ({
  useAddTrackedItem: useAddTrackedItemMock,
}));

// Imported after the mocks above so ShowFichePage resolves the mocked hooks.
import { ShowFichePage } from '../../../src/features/media/ShowFichePage.js';

function createTestRouter(initialPath: string): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const showRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/shows/$tmdbId',
    component: ShowFichePage,
  });
  const routeTree = rootRoute.addChildren([showRoute]);
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  return createRouter({ routeTree, history });
}

function renderShowFichePage(tmdbId = 1399): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createTestRouter(`/shows/${tmdbId}`);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const sampleShow: ShowAggregate = {
  show: {
    tmdbId: 1399,
    tvdbId: null,
    imdbId: null,
    title: 'Game of Thrones',
    originalTitle: 'Game of Thrones',
    overview: 'Nine noble families fight for control of the mythical land of Westeros.',
    posterPath: '/poster.jpg',
    firstAirDate: '2011-04-17',
  },
  seasons: [
    {
      season: {
        tmdbId: 3624,
        seasonNumber: 1,
        title: 'Season 1',
        overview: null,
        posterPath: null,
        airDate: '2011-04-17',
      },
      episodes: [
        {
          tmdbId: 63056,
          episodeNumber: 1,
          title: 'Winter Is Coming',
          overview: null,
          airDate: '2011-04-17',
          runtimeMinutes: 62,
        },
        {
          tmdbId: 63057,
          episodeNumber: 2,
          title: 'The Kingsroad',
          overview: null,
          airDate: '2011-04-24',
          runtimeMinutes: 56,
        },
      ],
    },
    {
      season: {
        tmdbId: 3625,
        seasonNumber: 2,
        title: 'Season 2',
        overview: null,
        posterPath: null,
        airDate: '2012-04-01',
      },
      episodes: [
        {
          tmdbId: 63100,
          episodeNumber: 1,
          title: 'The North Remembers',
          overview: null,
          airDate: '2012-04-01',
          runtimeMinutes: 55,
        },
      ],
    },
  ],
};

function pendingState(): UseShowResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successState(show: ShowAggregate): UseShowResult {
  return { data: show, isPending: false, isError: false, error: null };
}

function notFoundErrorState(): UseShowResult {
  return {
    data: undefined,
    isPending: false,
    isError: true,
    error: new ApiError(createProblemDetails({ title: 'Not Found', status: 404, code: 'MEDIA_NOT_FOUND' })),
  };
}

function genericErrorState(): UseShowResult {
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

describe('ShowFichePage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should read the tmdbId route param as a number and pass it to useShow', async () => {
    useShowMock.mockReturnValue(pendingState());
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage(1399);

    await waitFor(() => expect(useShowMock).toHaveBeenCalledWith(1399));
  });

  it('should show a spinner while the show query is pending', async () => {
    useShowMock.mockReturnValue(pendingState());
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render the "not found" ErrorBanner message when the show query fails with a 404 MEDIA_NOT_FOUND', async () => {
    useShowMock.mockReturnValue(notFoundErrorState());
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(i18n.t('media.notFound'));
  });

  it('should render the generic error message for a non-404 failure', async () => {
    useShowMock.mockReturnValue(genericErrorState());
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(i18n.t('errors.generic'));
  });

  it('should render the show title, overview, poster and first-air-date year on success', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    expect(await screen.findByText('Game of Thrones')).toBeInTheDocument();
    expect(screen.getByText(/Nine noble families fight for control/)).toBeInTheDocument();
    expect(screen.getByAltText('Game of Thrones')).toHaveAttribute('src', expect.stringContaining('/poster.jpg'));
    expect(screen.getByText('2011')).toBeInTheDocument();
  });

  it('should render each season with its season number and episode count', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    await screen.findByText('Game of Thrones');
    expect(screen.getByText(i18n.t('media.season', { number: 1 }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('media.episodesCount', { count: 2 }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('media.season', { number: 2 }))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('media.episodesCount', { count: 1 }))).toBeInTheDocument();
  });

  it('should render the TMDB attribution footer', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    expect(await screen.findByText(i18n.t('media.tmdbAttribution'))).toBeInTheDocument();
  });

  it('should render an "add to library" button with the i18n label', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    expect(await screen.findByRole('button', { name: i18n.t('media.addToLibrary') })).toBeInTheDocument();
  });

  it('should call mutate with the tmdbId and mediaType "show" when the add-to-library button is clicked', async () => {
    const mutate = vi.fn();
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation(mutate));
    const user = userEvent.setup();

    renderShowFichePage(1399);

    await user.click(await screen.findByRole('button', { name: i18n.t('media.addToLibrary') }));

    expect(mutate).toHaveBeenCalledWith({ tmdbId: 1399, mediaType: 'show' });
  });

  it('should show the add-to-library button as loading (aria-busy, disabled) while the mutation is pending', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue({ mutate: vi.fn(), isPending: true, isError: false, isSuccess: false });

    renderShowFichePage();

    const button = await screen.findByRole('button', { name: i18n.t('media.addToLibrary') });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
  });

  it('should show an accessible confirmation once the item has been added', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: false, isSuccess: true });

    renderShowFichePage();

    const confirmation = await screen.findByRole('status', { name: i18n.t('media.addedToLibrary') });
    expect(confirmation).toBeInTheDocument();
  });

  it('should show an error message when the add-to-library mutation fails', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: true, isSuccess: false });

    renderShowFichePage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

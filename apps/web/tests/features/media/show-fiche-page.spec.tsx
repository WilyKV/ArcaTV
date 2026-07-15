/**
 * RED phase — T4b (Module C, front, fiches média + ajout au suivi), EXTENDED
 * in T5b (Module C, front, progression + marquage — intégration dans les
 * fiches média), EXTENDED AGAIN in tranche 3b-ii (Module « fiche série
 * épisodes enrichie », front, intégration de SeasonsAccordion dans la
 * fiche), EXTENDED AGAIN in E5 tranche 2 (Module C, front, "Où regarder" —
 * intégration de WhereToWatch dans la fiche).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/ShowFichePage.tsx
 *   - src/features/media/components/NextEpisodePanel.tsx (see
 *     next-episode-panel.spec.tsx for its own isolated coverage)
 *   - src/features/media/hooks/{use-show,use-add-tracked-item}.ts (mocked
 *     below — see use-show.spec.tsx / use-add-tracked-item.spec.tsx for
 *     their own isolated coverage)
 *   - src/features/tracking/hooks/{use-tracked-item,use-progress,
 *     use-next-episode,use-mark-episode-watched,use-mark-season-watched}.ts
 *     (T5a, already RED-then-Green'd on their own — see
 *     tests/features/tracking/*.spec.tsx — mocked below one level above
 *     their own TanStack Query wiring, same rationale as useShow/
 *     useAddTrackedItem)
 *   - src/features/media/hooks/use-watch-providers.ts (useWatchProviders —
 *     E5 tranche 2, see use-watch-providers.spec.tsx for its own isolated
 *     coverage) — mocked below, same rationale as the other hooks
 *   - src/features/media/components/WhereToWatch.tsx (E5 tranche 2 — see
 *     where-to-watch.spec.tsx for its own isolated coverage). ShowFichePage
 *     does not call useWatchProviders nor render WhereToWatch at all yet;
 *     it is rendered for real here (not mocked), fed by the mocked hook,
 *     mirroring how NextEpisodePanel/SeasonsAccordion are integrated above.
 *
 * NEW gaps introduced by tranche 3b-ii (this is why the tests added below
 * are RED, on top of the pre-existing "ShowFichePage.tsx doesn't exist yet"
 * reason above):
 *   - ShowFichePage.tsx does not call `useShowEpisodesView` at all yet, and
 *     does not render `SeasonsAccordion` (src/features/media/components/
 *     SeasonsAccordion.tsx — already implemented and unit-tested in
 *     isolation, see seasons-accordion.spec.tsx — it is used here for real,
 *     NOT mocked, exactly like NextEpisodePanel above: both are pure
 *     presentational components with no hooks of their own, so integration
 *     is proven by rendering them for real against mocked hook data).
 *   - src/features/tracking/hooks/use-unmark-episode-watched.ts
 *     (useUnmarkEpisodeWatched) DOES NOT EXIST — see
 *     tests/features/tracking/use-unmark-episode-watched.spec.tsx (new in
 *     this tranche) for its own isolated coverage. Mocked below exactly like
 *     the other T5a tracking-mutation hooks.
 *   - The pre-existing `SeasonWatchedButtons` component/tests (per-season
 *     "mark watched" buttons keyed on the ASSUMPTION i18n key
 *     `tracking.markSeasonWatched`) are SUPERSEDED by this tranche:
 *     SeasonsAccordion already exposes an equivalent (and strictly richer:
 *     per-episode toggle + per-season progress) "mark season watched"
 *     control of its own, keyed on the already-implemented
 *     `media.episodes.markSeason` i18n key. The two former tests asserting
 *     `tracking.markSeasonWatched`-labelled buttons have been REMOVED from
 *     this file and replaced by the new SeasonsAccordion-integration tests
 *     below — the Green-phase developer is expected to delete
 *     `SeasonWatchedButtons` from ShowFichePage.tsx and wire
 *     `onMarkSeasonWatched` straight to SeasonsAccordion's prop instead.
 *     `SeasonList` (the read-only, TMDB-only season/episode-count list) is
 *     UNCHANGED and stays rendered unconditionally (it doesn't depend on
 *     tracking status at all).
 *
 * i18n keys involved (only new/changed ones listed; the T4b/T5b list is
 * unchanged and omitted here for brevity):
 *       media.season / media.episodes.specials / media.episodes.untitled /
 *       media.episodes.toggleWatched / media.episodes.markSeason
 *                                     — already implemented, see
 *                                       SeasonsAccordion.tsx / its own spec.
 *
 * Mocking strategy: mock `useShow`, `useAddTrackedItem`, the five T5a
 * tracking hooks, AND (new) `useShowEpisodesView` / `useUnmarkEpisodeWatched`
 * directly (one level above the network/query-cache concerns already
 * covered by their own hook specs) — mirrors
 * tests/features/library/library-page.spec.tsx. This lets each test set
 * `{ data, isPending, isError, error }` / `{ mutate, isPending, isError,
 * isSuccess }` directly without juggling QueryClient/fetch mocking, while
 * still proving ShowFichePage (a) reads the `tmdbId` route param as a
 * number and forwards it to useShow, (b) renders each of the three query
 * states correctly (including the 404-vs-generic error distinction), (c)
 * wires the "add to library" button to the mutation with the right input
 * and reflects its pending/success/error states when the item is NOT
 * tracked, (d) swaps that button for a progress bar, a NextEpisodePanel and
 * (new in 3b-ii) a SeasonsAccordion fed by useShowEpisodesView, all wired to
 * the tracking hooks, when the item IS already tracked, and (e) — new in
 * 3b-ii — dispatches the mark vs. unmark mutation depending on the
 * `nextWatched` boolean SeasonsAccordion's `onToggleEpisodeWatched` callback
 * receives.
 *
 * A `beforeEach` gives every one of the tracking-hook mocks (now seven,
 * including useShowEpisodesView/useUnmarkEpisodeWatched) a benign default
 * (not-tracked / idle / empty seasons) so the pre-existing tests below —
 * none of which are about tracking — keep passing unchanged once
 * ShowFichePage calls these hooks unconditionally (Rules of Hooks: a
 * component can't call a hook only when "tracked", it must always call it
 * and vary the `enabled` option — or, for useShowEpisodesView, the
 * `trackedItemId`-vs-`undefined` argument — instead). Only the tests in the
 * new "when the item is already tracked" describe block below override that
 * default.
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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createProblemDetails,
  TrackStatus,
  type LibraryItem,
  type NextEpisodeResponse,
  type NextEpisodeSummary,
  type ProgressResponse,
  type ShowAggregate,
  type ShowEpisodesViewResponse,
  type WatchProvidersResponse,
} from '@arcatv/shared';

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

interface UseTrackedItemByTmdbResult {
  readonly data: LibraryItem | null | undefined;
  readonly isPending: boolean;
  readonly isSuccess: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseTrackingQueryOptions {
  readonly enabled?: boolean;
}

interface UseProgressResult {
  readonly data: ProgressResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseNextEpisodeResult {
  readonly data: NextEpisodeResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface MarkEpisodeWatchedVars {
  readonly episodeId: string;
  readonly watchedAt?: string;
}

interface UseMarkEpisodeWatchedResult {
  readonly mutate: (vars: MarkEpisodeWatchedVars) => void;
  readonly isPending: boolean;
}

interface UseMarkSeasonWatchedResult {
  readonly mutate: (seasonNumber: number) => void;
  readonly isPending: boolean;
}

interface UseShowEpisodesViewResult {
  readonly data: ShowEpisodesViewResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseUnmarkEpisodeWatchedResult {
  readonly mutate: (episodeId: string) => void;
  readonly isPending: boolean;
}

interface UseWatchProvidersResult {
  readonly data: WatchProvidersResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

// Refactor: ShowFichePage now drives the seasons/episodes accordion (tracked
// or not) from `useShowEpisodesByTmdb(tmdbId)`, and all watch mutations flow
// through the single `useShowWatchActions(tmdbId, tracked)` bundle. These two
// hooks replace the former useShowEpisodesView / useMark*/useUnmark* wiring.
interface UseShowEpisodesByTmdbResult {
  readonly data: ShowEpisodesViewResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

interface UseShowWatchActionsResult {
  readonly toggleEpisode: (episodeId: string, nextWatched: boolean) => void;
  readonly toggleSeason: (seasonNumber: number, nextWatched: boolean) => void;
  readonly isBusy: boolean;
}

const useShowMock = vi.hoisted(() => vi.fn<(tmdbId: number) => UseShowResult>());
const useAddTrackedItemMock = vi.hoisted(() => vi.fn<() => UseAddTrackedItemResult>());
const useTrackedItemByTmdbMock = vi.hoisted(() =>
  vi.fn<(tmdbId: number, mediaType: 'show' | 'movie') => UseTrackedItemByTmdbResult>(),
);
const useProgressMock = vi.hoisted(() =>
  vi.fn<(trackedItemId: string, options?: UseTrackingQueryOptions) => UseProgressResult>(),
);
const useNextEpisodeMock = vi.hoisted(() =>
  vi.fn<(trackedItemId: string, options?: UseTrackingQueryOptions) => UseNextEpisodeResult>(),
);
const useMarkEpisodeWatchedMock = vi.hoisted(() =>
  vi.fn<(trackedItemId: string) => UseMarkEpisodeWatchedResult>(),
);
const useMarkSeasonWatchedMock = vi.hoisted(() =>
  vi.fn<(trackedItemId: string) => UseMarkSeasonWatchedResult>(),
);
const useShowEpisodesViewMock = vi.hoisted(() =>
  vi.fn<(trackedItemId: string | undefined) => UseShowEpisodesViewResult>(),
);
const useUnmarkEpisodeWatchedMock = vi.hoisted(() =>
  vi.fn<(trackedItemId: string) => UseUnmarkEpisodeWatchedResult>(),
);
const useWatchProvidersMock = vi.hoisted(() =>
  vi.fn<(mediaType: 'show' | 'movie', tmdbId: number | undefined, region?: string) => UseWatchProvidersResult>(),
);
const useShowEpisodesByTmdbMock = vi.hoisted(() =>
  vi.fn<(tmdbId: number) => UseShowEpisodesByTmdbResult>(),
);
const useShowWatchActionsMock = vi.hoisted(() =>
  vi.fn<(tmdbId: number, tracked: LibraryItem | null) => UseShowWatchActionsResult>(),
);

vi.mock('../../../src/features/media/hooks/use-show.js', () => ({ useShow: useShowMock }));
vi.mock('../../../src/features/media/hooks/use-add-tracked-item.js', () => ({
  useAddTrackedItem: useAddTrackedItemMock,
}));
vi.mock('../../../src/features/tracking/hooks/use-tracked-item.js', () => ({
  useTrackedItemByTmdb: useTrackedItemByTmdbMock,
}));
vi.mock('../../../src/features/tracking/hooks/use-progress.js', () => ({ useProgress: useProgressMock }));
vi.mock('../../../src/features/tracking/hooks/use-next-episode.js', () => ({
  useNextEpisode: useNextEpisodeMock,
}));
vi.mock('../../../src/features/tracking/hooks/use-mark-episode-watched.js', () => ({
  useMarkEpisodeWatched: useMarkEpisodeWatchedMock,
}));
vi.mock('../../../src/features/tracking/hooks/use-mark-season-watched.js', () => ({
  useMarkSeasonWatched: useMarkSeasonWatchedMock,
}));
// New in tranche 3b-ii — see the docstring above for why these two hooks
// don't exist in src/ yet.
vi.mock('../../../src/features/tracking/hooks/use-show-episodes-view.js', () => ({
  useShowEpisodesView: useShowEpisodesViewMock,
}));
vi.mock('../../../src/features/tracking/hooks/use-unmark-episode-watched.js', () => ({
  useUnmarkEpisodeWatched: useUnmarkEpisodeWatchedMock,
}));
// E5 tranche 2 addition — see the docstring above for why this hook doesn't
// exist in src/ yet.
vi.mock('../../../src/features/media/hooks/use-watch-providers.js', () => ({
  useWatchProviders: useWatchProvidersMock,
}));
// Refactor: the two hooks ShowFichePage now actually uses. The old
// useShowEpisodesView / useUnmarkEpisodeWatched vi.mock declarations above are
// left in place (harmless — the component no longer imports them) so the file
// keeps setting their benign defaults; only the assertions changed.
vi.mock('../../../src/features/tracking/hooks/use-show-episodes-by-tmdb.js', () => ({
  useShowEpisodesByTmdb: useShowEpisodesByTmdbMock,
}));
vi.mock('../../../src/features/tracking/hooks/use-show-watch-actions.js', () => ({
  useShowWatchActions: useShowWatchActionsMock,
}));

// T6a addition: ShowFichePage is expected to render the real FavoriteButton
// (props { tmdbId, mediaType }). Its own behaviour (toggle, mutate wiring,
// busy state) is covered in isolation by
// tests/features/favorites/favorite-button.spec.tsx, so here the component
// is mocked out to a simple stub — this spec only proves ShowFichePage
// renders it (integration), without pulling in useFavoriteByTmdb/
// useAddFavorite/useRemoveFavorite mocking concerns.
vi.mock('../../../src/features/media/components/MediaActionBar.js', () => ({
  MediaActionBar: (): JSX.Element => <div data-testid="media-action-bar" />,
}));

// T6b addition: ShowFichePage is expected to render the real RatingWidget
// (props { targetType, tmdbId }). Its own behaviour (star radios, upsert/
// delete wiring, busy/loading states) is covered in isolation by
// tests/features/ratings/rating-widget.spec.tsx, so here the component is
// mocked out to a simple stub — this spec only proves ShowFichePage renders
// it (integration), without pulling in useRatingByTarget/useUpsertRating/
// useDeleteRating mocking concerns.
vi.mock('../../../src/features/ratings/components/RatingWidget.js', () => ({
  RatingWidget: (): JSX.Element => <div data-testid="rating-widget" />,
}));

// T6c-b addition: ShowFichePage is expected to render the real
// AddToListButton (props { tmdbId, mediaType }). Its own behaviour (list
// select population, busy/success states, mutate wiring) is covered in
// isolation by tests/features/lists/add-to-list-button.spec.tsx, so here the
// component is mocked out to a simple stub — this spec only proves
// ShowFichePage renders it (integration), without pulling in useLists/
// useAddListItem mocking concerns.
vi.mock('../../../src/features/lists/components/AddToListButton.js', () => ({
  AddToListButton: (): JSX.Element => <div data-testid="add-to-list-button" />,
}));

// Comments addition: ShowFichePage renders the real CommentSection (a
// cloud-only feature reading useAuth + comment hooks). Its own behaviour is
// covered in isolation by tests/features/comments/comment-section.spec.tsx, so
// it is stubbed here to keep this spec free of AuthProvider/comment-hook
// mocking concerns.
vi.mock('../../../src/features/comments/components/CommentSection.js', () => ({
  CommentSection: (): JSX.Element => <div data-testid="comment-section" />,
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

// --- T5b defaults for the five T5a tracking hooks ---------------------------
//
// Every existing (T4b) test below exercises the NOT-tracked path, so the
// `beforeEach` wires all five tracking-hook mocks to a benign "not tracked /
// idle" default. Only the "when the item is already tracked" describe block
// further down overrides these with tracked-state values.

function notTrackedState(): UseTrackedItemByTmdbResult {
  return { data: null, isPending: false, isSuccess: true, isError: false, error: null };
}

function trackedState(item: LibraryItem): UseTrackedItemByTmdbResult {
  return { data: item, isPending: false, isSuccess: true, isError: false, error: null };
}

function idleProgress(): UseProgressResult {
  return { data: undefined, isPending: false, isError: false, error: null };
}

function showProgressState(percent: number, watchedEpisodes = 4, totalEpisodes = 10): UseProgressResult {
  return {
    data: { mediaType: 'show', watchedEpisodes, totalEpisodes, percent },
    isPending: false,
    isError: false,
    error: null,
  };
}

function idleNextEpisodeState(): UseNextEpisodeResult {
  return { data: { episode: null }, isPending: false, isError: false, error: null };
}

function nextEpisodeState(episode: NextEpisodeSummary): UseNextEpisodeResult {
  return { data: { episode }, isPending: false, isError: false, error: null };
}

function idleMarkEpisodeWatched(
  mutate: (vars: MarkEpisodeWatchedVars) => void = vi.fn(),
): UseMarkEpisodeWatchedResult {
  return { mutate, isPending: false };
}

function idleMarkSeasonWatched(mutate: (seasonNumber: number) => void = vi.fn()): UseMarkSeasonWatchedResult {
  return { mutate, isPending: false };
}

// --- 3b-ii defaults for useShowEpisodesView / useUnmarkEpisodeWatched -------
//
// The `{ seasons: [] }` shape mirrors what the real endpoint returns for a
// movie TrackedItem or (here) for a not-yet-fetched/idle show; every
// pre-existing test below (none of which are about episode-level tracking)
// gets this benign default so SeasonsAccordion never crashes on `undefined`
// seasons.

function idleEpisodesView(): UseShowEpisodesViewResult {
  return { data: { seasons: [] }, isPending: false, isError: false, error: null };
}

function pendingEpisodesView(): UseShowEpisodesViewResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function episodesViewState(seasons: ShowEpisodesViewResponse['seasons']): UseShowEpisodesViewResult {
  return { data: { seasons }, isPending: false, isError: false, error: null };
}

function idleUnmarkEpisodeWatched(mutate: (episodeId: string) => void = vi.fn()): UseUnmarkEpisodeWatchedResult {
  return { mutate, isPending: false };
}

// --- Refactor defaults for useShowEpisodesByTmdb / useShowWatchActions ------
//
// useShowEpisodesByTmdb reuses the exact `{ data, isPending, isError, error }`
// shape of the former useShowEpisodesView mock, so the idle/pending/state
// helpers above are shared. useShowWatchActions returns the callback bundle;
// tests that assert on a specific callback pass it in via `overrides` and keep
// the captured `vi.fn()`.

function idleWatchActions(overrides: Partial<UseShowWatchActionsResult> = {}): UseShowWatchActionsResult {
  return { toggleEpisode: vi.fn(), toggleSeason: vi.fn(), isBusy: false, ...overrides };
}

// --- E5 tranche 2 default for useWatchProviders -----------------------------
//
// A benign "no provider available" default so the pre-existing tests below
// (none of which are about "Où regarder") keep passing unchanged once
// ShowFichePage calls useWatchProviders unconditionally.

function noWatchProviders(): UseWatchProvidersResult {
  return { data: { region: 'FR', link: null, flatrate: [], rent: [], buy: [] }, isPending: false, isError: false };
}

const sampleShowWatchProviders: WatchProvidersResponse = {
  region: 'FR',
  link: 'https://www.themoviedb.org/tv/1399-watch',
  flatrate: [{ providerId: 8, name: 'Netflix', logoPath: '/netflix-logo.png' }],
  rent: [],
  buy: [],
};

describe('ShowFichePage', () => {
  beforeEach(() => {
    useTrackedItemByTmdbMock.mockReturnValue(notTrackedState());
    useProgressMock.mockReturnValue(idleProgress());
    useNextEpisodeMock.mockReturnValue(idleNextEpisodeState());
    useMarkEpisodeWatchedMock.mockReturnValue(idleMarkEpisodeWatched());
    useMarkSeasonWatchedMock.mockReturnValue(idleMarkSeasonWatched());
    useShowEpisodesViewMock.mockReturnValue(idleEpisodesView());
    useUnmarkEpisodeWatchedMock.mockReturnValue(idleUnmarkEpisodeWatched());
    useWatchProvidersMock.mockReturnValue(noWatchProviders());
    useShowEpisodesByTmdbMock.mockReturnValue(idleEpisodesView());
    useShowWatchActionsMock.mockReturnValue(idleWatchActions());
  });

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

  it('should render the seasons/episodes accordion fed by useShowEpisodesByTmdb (even when not tracked)', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());
    useShowEpisodesByTmdbMock.mockReturnValue(
      episodesViewState([
        {
          seasonNumber: 1,
          watchedCount: 0,
          totalCount: 2,
          isComplete: false,
          episodes: [
            {
              episodeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              episodeNumber: 1,
              title: 'Winter Is Coming',
              airDate: '2011-04-17',
              watched: false,
            },
            {
              episodeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              episodeNumber: 2,
              title: 'The Kingsroad',
              airDate: '2011-04-24',
              watched: false,
            },
          ],
        },
        {
          seasonNumber: 2,
          watchedCount: 0,
          totalCount: 1,
          isComplete: false,
          episodes: [
            {
              episodeId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              episodeNumber: 1,
              title: 'The North Remembers',
              airDate: '2012-04-01',
              watched: false,
            },
          ],
        },
      ]),
    );

    renderShowFichePage();

    await screen.findByText('Game of Thrones');
    expect(
      screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 1 })) }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(i18n.t('media.season', { number: 2 })) }),
    ).toBeInTheDocument();
    expect(screen.getByText('0/2')).toBeInTheDocument();
    expect(screen.getByText('0/1')).toBeInTheDocument();
  });

  it('should render the TMDB attribution footer', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    expect(await screen.findByText(i18n.t('media.tmdbAttribution'))).toBeInTheDocument();
  });

  it('should call useWatchProviders with mediaType "show" and the tmdbId route param', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage(1399);

    await waitFor(() => expect(useWatchProvidersMock).toHaveBeenCalledWith('show', 1399));
  });

  it('should render the WhereToWatch section fed by useWatchProviders', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());
    useWatchProvidersMock.mockReturnValue({ data: sampleShowWatchProviders, isPending: false, isError: false });

    renderShowFichePage(1399);

    expect(await screen.findByText(i18n.t('media.whereToWatch.title'))).toBeInTheDocument();
    expect(screen.getByText('Netflix')).toBeInTheDocument();
  });

  it('should render the MediaActionBar', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    expect(await screen.findByTestId('media-action-bar')).toBeInTheDocument();
  });

  it('should render the RatingWidget', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    expect(await screen.findByTestId('rating-widget')).toBeInTheDocument();
  });

  it('should render the AddToListButton', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage();

    expect(await screen.findByTestId('add-to-list-button')).toBeInTheDocument();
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

  it('should call useTrackedItemByTmdb with the tmdbId route param (not-tracked path)', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage(1399);

    await waitFor(() => expect(useTrackedItemByTmdbMock).toHaveBeenCalledWith(1399, 'show'));
  });

  it('should call useShowEpisodesByTmdb with the tmdbId route param even when the show is not tracked', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage(1399);

    await waitFor(() => expect(useShowEpisodesByTmdbMock).toHaveBeenCalledWith(1399));
  });

  it('should NOT render a SeasonsAccordion episode checkbox when the show is not tracked', async () => {
    useShowMock.mockReturnValue(successState(sampleShow));
    useAddTrackedItemMock.mockReturnValue(idleMutation());

    renderShowFichePage(1399);

    await screen.findByText('Game of Thrones');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: i18n.t('media.episodes.markSeason') })).not.toBeInTheDocument();
  });

  describe('when the item is already tracked', () => {
    const trackedItemId = '33333333-3333-4333-8333-333333333333';

    const trackedItem: LibraryItem = {
      trackedItemId,
      mediaType: 'show',
      tmdbId: 1399,
      title: 'Game of Thrones',
      posterPath: '/poster.jpg',
      status: TrackStatus.WATCHING,
      // Required LibraryItem field (derived "Terminé" status); mirrors status.
      effectiveStatus: TrackStatus.WATCHING,
      // Required field of the extended LibraryItem contract (library overhaul
      // v2); neutral default, no test asserts on the rating value.
      rating: null,
      progress: { mediaType: 'show', watchedEpisodes: 4, totalEpisodes: 10, percent: 40 },
      updatedAt: new Date().toISOString(),
    };

    const upcomingEpisode: NextEpisodeSummary = {
      episodeId: '55555555-5555-4555-8555-555555555555',
      seasonNumber: 1,
      episodeNumber: 3,
      title: 'Lord Snow',
      airDate: '2011-05-01',
    };

    const watchedEpisodeId = '11111111-1111-4111-8111-111111111111';
    const unwatchedEpisodeId = '22222222-2222-4222-8222-222222222222';

    const episodesViewSeasons: ShowEpisodesViewResponse['seasons'] = [
      {
        seasonNumber: 1,
        watchedCount: 1,
        totalCount: 2,
        isComplete: false,
        episodes: [
          {
            episodeId: watchedEpisodeId,
            episodeNumber: 1,
            title: 'Winter Is Coming',
            airDate: '2011-04-17',
            watched: true,
          },
          {
            episodeId: unwatchedEpisodeId,
            episodeNumber: 2,
            title: 'The Kingsroad',
            airDate: '2011-04-24',
            watched: false,
          },
        ],
      },
    ];

    beforeEach(() => {
      useShowMock.mockReturnValue(successState(sampleShow));
      useAddTrackedItemMock.mockReturnValue(idleMutation());
      useTrackedItemByTmdbMock.mockReturnValue(trackedState(trackedItem));
      useProgressMock.mockReturnValue(showProgressState(40, 4, 10));
      useNextEpisodeMock.mockReturnValue(nextEpisodeState(upcomingEpisode));
      useShowEpisodesByTmdbMock.mockReturnValue(episodesViewState(episodesViewSeasons));
    });

    it('should query progress and next-episode with the resolved trackedItemId, enabled', async () => {
      renderShowFichePage(1399);

      await screen.findByText('Game of Thrones');
      expect(useProgressMock).toHaveBeenCalledWith(trackedItemId, { enabled: true });
      expect(useNextEpisodeMock).toHaveBeenCalledWith(trackedItemId, { enabled: true });
    });

    it('should render a progressbar reflecting the show percent from useProgress', async () => {
      // Override the describe-level beforeEach's non-empty seasons: with
      // seasons present, SeasonsAccordion renders its own per-season
      // `role="progressbar"`, making a bare `findByRole('progressbar')`
      // ambiguous (multiple matches). Only the page-level percent is under
      // test here, so empty seasons keep the accordion from rendering any
      // progressbar of its own — neutral for this test's intent.
      useShowEpisodesByTmdbMock.mockReturnValue(episodesViewState([]));

      renderShowFichePage(1399);

      const progressbar = await screen.findByRole('progressbar');
      expect(progressbar).toHaveAttribute('aria-valuenow', '40');
      expect(progressbar).toHaveAttribute('aria-valuemin', '0');
      expect(progressbar).toHaveAttribute('aria-valuemax', '100');
      expect(screen.getByText('40%')).toBeInTheDocument();
    });

    it('should NOT render the "add to library" button', async () => {
      renderShowFichePage(1399);

      await screen.findByText('Game of Thrones');
      expect(screen.queryByRole('button', { name: i18n.t('media.addToLibrary') })).not.toBeInTheDocument();
    });

    it('should render the NextEpisodePanel wired to useNextEpisode', async () => {
      renderShowFichePage(1399);

      expect(await screen.findByRole('button', { name: i18n.t('tracking.markWatched') })).toBeInTheDocument();
    });

    it('should call watchActions.toggleEpisode with (episodeId, true) when the NextEpisodePanel "J\'ai regardé" button is clicked', async () => {
      const toggleEpisode = vi.fn();
      useShowWatchActionsMock.mockReturnValue(idleWatchActions({ toggleEpisode }));
      const user = userEvent.setup();

      renderShowFichePage(1399);

      await user.click(await screen.findByRole('button', { name: i18n.t('tracking.markWatched') }));

      expect(toggleEpisode).toHaveBeenCalledWith(upcomingEpisode.episodeId, true);
    });

    it("should reflect watchActions.isBusy as the NextEpisodePanel's isMarking state", async () => {
      useShowWatchActionsMock.mockReturnValue(idleWatchActions({ isBusy: true }));

      renderShowFichePage(1399);

      const button = await screen.findByRole('button', { name: i18n.t('tracking.markWatched') });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-busy', 'true');
    });

    // --- 3b-ii: SeasonsAccordion integration --------------------------------
    //
    // SeasonsAccordion itself (season headers, open/close, episode rows,
    // ordering, season-0 labelling, etc.) is already fully covered in
    // isolation by seasons-accordion.spec.tsx. The tests below only prove
    // ShowFichePage wires it correctly: fed by useShowEpisodesView, and its
    // two callback props dispatching to the right tracking mutation with the
    // right argument.

    it('should call useShowEpisodesByTmdb with the tmdbId route param when tracked', async () => {
      renderShowFichePage(1399);

      await screen.findByText('Game of Thrones');
      expect(useShowEpisodesByTmdbMock).toHaveBeenCalledWith(1399);
    });

    it('should construct useShowWatchActions with the tmdbId and the resolved tracked item', async () => {
      renderShowFichePage(1399);

      await screen.findByText('Game of Thrones');
      expect(useShowWatchActionsMock).toHaveBeenCalledWith(1399, trackedItem);
    });

    it('should render the SeasonsAccordion fed by useShowEpisodesByTmdb\'s seasons', async () => {
      renderShowFichePage(1399);

      await screen.findByText('Game of Thrones');
      expect(screen.getByText(i18n.t('media.season', { number: 1 }))).toBeInTheDocument();
      expect(screen.getByText('1/2')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: i18n.t('media.episodes.markSeason') })).toBeInTheDocument();
    });

    it('should NOT render the SeasonsAccordion while the episodes query is pending', async () => {
      useShowEpisodesByTmdbMock.mockReturnValue(pendingEpisodesView());

      renderShowFichePage(1399);

      await screen.findByText('Game of Thrones');
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: i18n.t('media.episodes.markSeason') })).not.toBeInTheDocument();
    });

    it('should call watchActions.toggleSeason with (seasonNumber, true) for an incomplete season', async () => {
      const toggleSeason = vi.fn();
      useShowWatchActionsMock.mockReturnValue(idleWatchActions({ toggleSeason }));
      const user = userEvent.setup();

      renderShowFichePage(1399);

      await user.click(await screen.findByRole('button', { name: i18n.t('media.episodes.markSeason') }));

      expect(toggleSeason).toHaveBeenCalledWith(1, true);
    });

    it('should call watchActions.toggleEpisode with (episodeId, true) when an unwatched episode is checked via the accordion', async () => {
      const toggleEpisode = vi.fn();
      useShowWatchActionsMock.mockReturnValue(idleWatchActions({ toggleEpisode }));
      const user = userEvent.setup();

      renderShowFichePage(1399);

      const seasonToggle = (await screen.findByText(i18n.t('media.season', { number: 1 }))).closest('button')!;
      await user.click(seasonToggle);
      const checkboxes = screen.getAllByRole('checkbox');

      await user.click(checkboxes[1]!);

      expect(toggleEpisode).toHaveBeenCalledWith(unwatchedEpisodeId, true);
    });

    it('should call watchActions.toggleEpisode with (episodeId, false) when a watched episode is unchecked via the accordion', async () => {
      const toggleEpisode = vi.fn();
      useShowWatchActionsMock.mockReturnValue(idleWatchActions({ toggleEpisode }));
      const user = userEvent.setup();

      renderShowFichePage(1399);

      const seasonToggle = (await screen.findByText(i18n.t('media.season', { number: 1 }))).closest('button')!;
      await user.click(seasonToggle);
      const checkboxes = screen.getAllByRole('checkbox');

      await user.click(checkboxes[0]!);

      expect(toggleEpisode).toHaveBeenCalledWith(watchedEpisodeId, false);
    });

    it(
      'should NOT render a progressbar (defensive guard) when useProgress unexpectedly resolves to a ' +
        'movie-shaped payload for what the show fiche page treats as a show',
      async () => {
        // Empty seasons so the accordion (which renders its own per-season
        // progressbars) never contributes one — isolating the page-level guard.
        useShowEpisodesByTmdbMock.mockReturnValue(episodesViewState([]));
        useProgressMock.mockReturnValue({
          data: { mediaType: 'movie', status: TrackStatus.WATCHING },
          isPending: false,
          isError: false,
          error: null,
        });

        renderShowFichePage(1399);

        await screen.findByText('Game of Thrones');
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      },
    );
  });
});

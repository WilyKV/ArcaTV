/**
 * RED phase — E6 tranche 2 (page Statistiques).
 *
 * Production code under test does not exist yet:
 *   - src/features/stats/StatsPage.tsx
 *   - src/features/stats/hooks/use-stats.ts (useStats) — mocked here, the
 *     real TanStack Query wiring is covered by
 *     tests/features/stats/use-stats.spec.tsx
 *   - the `stats.*` i18n keys (fr/en): stats.title, stats.watchTime,
 *     stats.months, stats.days, stats.hours, stats.episodesWatched,
 *     stats.showsWatched, stats.moviesWatched
 *
 * Mocking strategy: mock `useStats` directly (one level above the
 * network/query-cache concerns already covered by
 * tests/features/stats/use-stats.spec.tsx) — mirrors
 * tests/features/favorites/favorites-page.spec.tsx.
 *
 * Markup contract assumed by these tests (a Green implementation must
 * satisfy it, but stays free to choose everything else): each stat card is
 * exposed as an accessible `role="group"` labelled via `aria-label` with the
 * corresponding i18n label, so a value can be queried unambiguously via
 * `within(getByRole('group', { name })).getByText(value)` regardless of the
 * exact surrounding markup/wording. This mirrors the "group + aria-label"
 * pattern already used for `ViewToggle` in LibraryPage.tsx. The watch-time
 * decomposition is a `stats.watchTime`-labelled group nesting three
 * sub-groups labelled `stats.months` / `stats.days` / `stats.hours`.
 *
 * Route mounting: a local TanStack memory router with its own `/stats`
 * route (not importing src/router.tsx) — same "page-local router"
 * convention as favorites-page.spec.tsx. Route-tree/auth-guard wiring for
 * `/stats` is covered separately by tests/router/stats-route.spec.tsx.
 *
 * IMPORTANT: RouterProvider resolves the initial route asynchronously, so
 * the first DOM query in every test uses `findBy*`.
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
import { render, screen, within } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StatsResponse } from '@bingelog/shared';

import { formatWatchDuration } from '../../../src/features/stats/format-watch-duration.js';
import i18n from '../../../src/i18n/index.js';

interface UseStatsResult {
  readonly data: StatsResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

const useStatsMock = vi.hoisted(() => vi.fn<() => UseStatsResult>());

vi.mock('../../../src/features/stats/hooks/use-stats.js', () => ({
  useStats: useStatsMock,
}));

// Imported after the mock above so StatsPage resolves the mocked useStats.
import { StatsPage } from '../../../src/features/stats/StatsPage.js';

function createTestRouter(): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const statsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/stats', component: StatsPage });
  const routeTree = rootRoute.addChildren([statsRoute]);
  const history = createMemoryHistory({ initialEntries: ['/stats'] });
  return createRouter({ routeTree, history });
}

function renderStatsPage(): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createTestRouter();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/**
 * `totalRuntimeMinutes` deliberately pinned to 291180 — the same value
 * documented in format-watch-duration.spec.ts as decomposing into exactly
 * 6 months / 22 days / 5 hours (the brief's TV Time-style example).
 */
const sampleStats: StatsResponse = {
  watchedEpisodeCount: 120,
  watchedShowCount: 8,
  watchedMovieCount: 15,
  episodesRuntimeMinutes: 5400,
  moviesRuntimeMinutes: 1800,
  totalRuntimeMinutes: 291180,
};

function pendingState(): UseStatsResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successState(data: StatsResponse): UseStatsResult {
  return { data, isPending: false, isError: false, error: null };
}

function errorState(): UseStatsResult {
  return { data: undefined, isPending: false, isError: true, error: new Error('boom') };
}

describe('StatsPage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render the page title', async () => {
    useStatsMock.mockReturnValue(successState(sampleStats));

    renderStatsPage();

    expect(await screen.findByText(i18n.t('stats.title'))).toBeInTheDocument();
  });

  it('should show a spinner while the stats query is pending', async () => {
    useStatsMock.mockReturnValue(pendingState());

    renderStatsPage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render an ErrorBanner when the query fails', async () => {
    useStatsMock.mockReturnValue(errorState());

    renderStatsPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('should render the watched episodes counter with its label and value', async () => {
    useStatsMock.mockReturnValue(successState(sampleStats));

    renderStatsPage();

    const card = await screen.findByRole('group', { name: i18n.t('stats.episodesWatched') });
    expect(within(card).getByText('120')).toBeInTheDocument();
  });

  it('should render the watched shows counter with its label and value', async () => {
    useStatsMock.mockReturnValue(successState(sampleStats));

    renderStatsPage();

    const card = await screen.findByRole('group', { name: i18n.t('stats.showsWatched') });
    expect(within(card).getByText('8')).toBeInTheDocument();
  });

  it('should render the watched movies counter with its label and value', async () => {
    useStatsMock.mockReturnValue(successState(sampleStats));

    renderStatsPage();

    const card = await screen.findByRole('group', { name: i18n.t('stats.moviesWatched') });
    expect(within(card).getByText('15')).toBeInTheDocument();
  });

  it('should render the watch-time decomposition (months/days/hours) matching formatWatchDuration(totalRuntimeMinutes)', async () => {
    useStatsMock.mockReturnValue(successState(sampleStats));
    const expected = formatWatchDuration(sampleStats.totalRuntimeMinutes);

    renderStatsPage();

    const watchTimeCard = await screen.findByRole('group', { name: i18n.t('stats.watchTime') });
    expect(within(watchTimeCard).getByRole('group', { name: i18n.t('stats.months') })).toHaveTextContent(
      String(expected.months),
    );
    expect(within(watchTimeCard).getByRole('group', { name: i18n.t('stats.days') })).toHaveTextContent(
      String(expected.days),
    );
    expect(within(watchTimeCard).getByRole('group', { name: i18n.t('stats.hours') })).toHaveTextContent(
      String(expected.hours),
    );
  });

  it('should render the exact 6-months/22-days/5-hours decomposition for the fixture totalRuntimeMinutes (291180)', async () => {
    useStatsMock.mockReturnValue(successState(sampleStats));

    renderStatsPage();

    const watchTimeCard = await screen.findByRole('group', { name: i18n.t('stats.watchTime') });
    expect(within(watchTimeCard).getByRole('group', { name: i18n.t('stats.months') })).toHaveTextContent('6');
    expect(within(watchTimeCard).getByRole('group', { name: i18n.t('stats.days') })).toHaveTextContent('22');
    expect(within(watchTimeCard).getByRole('group', { name: i18n.t('stats.hours') })).toHaveTextContent('5');
  });
});

/**
 * E4 (Calendrier « À venir », page).
 *
 * Mocks `useUpcoming` directly (one level above the network/query-cache
 * concerns covered by use-upcoming.spec.tsx) — mirrors
 * tests/features/stats/stats-page.spec.tsx. A page-local memory router mounts
 * `/calendar`; route-tree/auth-guard wiring is covered separately by
 * tests/router/calendar-route.spec.tsx.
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
import { render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { UpcomingEpisode, UpcomingEpisodesResponse } from '@arcatv/shared';

import i18n from '../../../src/i18n/index.js';

interface UseUpcomingResult {
  readonly data: UpcomingEpisodesResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

const useUpcomingMock = vi.hoisted(() => vi.fn<() => UseUpcomingResult>());

vi.mock('../../../src/features/calendar/hooks/use-upcoming.js', () => ({
  useUpcoming: useUpcomingMock,
}));

// Imported after the mock above so CalendarPage resolves the mocked hook.
import { CalendarPage } from '../../../src/features/calendar/CalendarPage.js';

function episode(overrides: Partial<UpcomingEpisode>): UpcomingEpisode {
  return {
    showTmdbId: 1399,
    showTitle: 'Game of Thrones',
    posterPath: null,
    episodeId: '11111111-1111-4111-8111-111111111111',
    seasonNumber: 8,
    episodeNumber: 3,
    title: 'The Long Night',
    airDate: '2026-08-01',
    ...overrides,
  };
}

function createTestRouter(): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const calendarRoute = createRoute({ getParentRoute: () => rootRoute, path: '/calendar', component: CalendarPage });
  const routeTree = rootRoute.addChildren([calendarRoute]);
  const history = createMemoryHistory({ initialEntries: ['/calendar'] });
  return createRouter({ routeTree, history });
}

function renderCalendarPage(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={createTestRouter()} />
    </QueryClientProvider>,
  );
}

function pendingState(): UseUpcomingResult {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successState(episodes: UpcomingEpisode[]): UseUpcomingResult {
  return { data: { episodes }, isPending: false, isError: false, error: null };
}

function errorState(): UseUpcomingResult {
  return { data: undefined, isPending: false, isError: true, error: new Error('boom') };
}

describe('CalendarPage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should render the page title', async () => {
    useUpcomingMock.mockReturnValue(successState([episode({})]));

    renderCalendarPage();

    expect(await screen.findByText(i18n.t('calendar.title'))).toBeInTheDocument();
  });

  it('should show a spinner while the query is pending', async () => {
    useUpcomingMock.mockReturnValue(pendingState());

    renderCalendarPage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render an ErrorBanner when the query fails', async () => {
    useUpcomingMock.mockReturnValue(errorState());

    renderCalendarPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('should render the empty-state message when there are no upcoming episodes', async () => {
    useUpcomingMock.mockReturnValue(successState([]));

    renderCalendarPage();

    expect(await screen.findByText(i18n.t('calendar.empty'))).toBeInTheDocument();
  });

  it('should render an episode with its show title, episode code and title', async () => {
    useUpcomingMock.mockReturnValue(successState([episode({ seasonNumber: 8, episodeNumber: 3, title: 'The Long Night' })]));

    renderCalendarPage();

    expect(await screen.findByText('Game of Thrones')).toBeInTheDocument();
    expect(screen.getByText('S08E03')).toBeInTheDocument();
    expect(screen.getByText('The Long Night')).toBeInTheDocument();
  });

  it('should link each show title to its fiche', async () => {
    useUpcomingMock.mockReturnValue(successState([episode({ showTmdbId: 1399 })]));

    renderCalendarPage();

    const link = await screen.findByRole('link', { name: 'Game of Thrones' });
    expect(link).toHaveAttribute('href', '/shows/1399');
  });

  it('should group episodes by air date into one heading per distinct date', async () => {
    useUpcomingMock.mockReturnValue(
      successState([
        episode({ episodeId: 'a1111111-1111-4111-8111-111111111111', airDate: '2026-08-01', episodeNumber: 3 }),
        episode({ episodeId: 'b2222222-2222-4222-8222-222222222222', airDate: '2026-08-01', episodeNumber: 4 }),
        episode({ episodeId: 'c3333333-3333-4333-8333-333333333333', airDate: '2026-08-08', episodeNumber: 5 }),
      ]),
    );

    renderCalendarPage();

    await screen.findAllByText('Game of Thrones');
    const headings = screen.getAllByRole('heading', { level: 2 });
    expect(headings).toHaveLength(2);
  });

  it('should expose each air-date heading with a machine-readable <time> element', async () => {
    useUpcomingMock.mockReturnValue(successState([episode({ airDate: '2026-08-01' })]));

    renderCalendarPage();

    await screen.findByText('Game of Thrones');
    const time = document.body.querySelector('time[datetime="2026-08-01"]');
    expect(time).not.toBeNull();
  });
});

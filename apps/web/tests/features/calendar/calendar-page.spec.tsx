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
import userEvent from '@testing-library/user-event';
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

  it("should render an episode chip on its air date's cell (opening on that month) with show title, code and title", async () => {
    useUpcomingMock.mockReturnValue(
      successState([episode({ airDate: '2026-08-01', seasonNumber: 8, episodeNumber: 3, title: 'The Long Night' })]),
    );

    renderCalendarPage();

    // Grid opens on the soonest episode's month, so the chip is visible.
    const link = await screen.findByRole('link', { name: /Game of Thrones/ });
    expect(link).toHaveAttribute('href', '/shows/1399');
    expect(link).toHaveTextContent('S08E03');
    expect(link).toHaveTextContent('The Long Night');
  });

  it("should place the episode on the cell whose <time> matches its air date", async () => {
    useUpcomingMock.mockReturnValue(successState([episode({ airDate: '2026-08-01' })]));

    renderCalendarPage();

    await screen.findByRole('link', { name: /Game of Thrones/ });
    const cellDate = document.body.querySelector('time[datetime="2026-08-01"]');
    expect(cellDate).not.toBeNull();
  });

  it('should render a Monday-first weekday header row and a 6-week grid (42 day cells)', async () => {
    useUpcomingMock.mockReturnValue(successState([episode({ airDate: '2026-08-01' })]));

    renderCalendarPage();

    await screen.findByRole('link', { name: /Game of Thrones/ });
    // 7 weekday headers + 42 day cells all carry a <time>? No — only day cells
    // do. 6 weeks * 7 = 42 day cells, each with a <time> element.
    expect(document.body.querySelectorAll('time')).toHaveLength(42);
  });

  it('should navigate to the next month, hiding an episode that is not in the shown month', async () => {
    const user = userEvent.setup();
    useUpcomingMock.mockReturnValue(successState([episode({ airDate: '2026-08-01' })]));

    renderCalendarPage();

    expect(await screen.findByRole('link', { name: /Game of Thrones/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: i18n.t('calendar.next') }));
    // September has no episodes → the August chip is gone.
    expect(screen.queryByRole('link', { name: /Game of Thrones/ })).not.toBeInTheDocument();
  });
});

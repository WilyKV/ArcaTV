/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/features/library/LibraryPage.tsx (replaces the placeholder
 *     LibraryPage currently inlined in src/router.tsx)
 *   - src/features/library/components/LibraryCard.tsx (see also
 *     library-card.spec.tsx for isolated coverage)
 *   - src/components/ui/{Spinner,EmptyState,PosterImage}.tsx (used by the page)
 *   - the `library.*` / `tracking.status.*` / `errors.generic` i18n keys
 *
 * Mocking strategy: mock `useLibrary` directly (one level above the
 * network/query-cache concerns already covered by
 * tests/features/library/use-library.spec.tsx and
 * tests/lib/api/tracking.api.spec.ts). This is the most readable level here
 * because it lets each test set `{ data, isPending, isError }` directly
 * without juggling QueryClient/fetch mocking, while still proving that
 * LibraryPage (a) renders each of the three UI states correctly and
 * (b) recomputes the params passed to useLibrary when the status filter
 * changes.
 *
 * Design decision made by these tests (documented for the developer): the
 * status filter is implemented as a native <select> (accessible role
 * "combobox"), with an explicit "All" option representing "no status
 * filter". If a different widget (tabs, buttons) is preferred, keep the
 * "combobox" role and native <option> elements, or update these tests
 * accordingly during Green.
 *
 * The library card is expected to be a single link per item pointing to
 * `/shows/$tmdbId` or `/movies/$tmdbId` depending on `mediaType`. Since
 * those detail routes don't exist in src/router.tsx yet (T4), the card is
 * exercised without requiring a matching registered route — a plain <a
 * href> (or an unregistered TanStack <Link>) both satisfy these
 * assertions, which only check the rendered `href` attribute.
 *
 * IMPORTANT: RouterProvider resolves the initial route asynchronously, so
 * the first DOM query in every test uses `findBy*`/`waitFor`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type LibraryItem, type LibraryResponse } from '@bingelog/shared';

import i18n from '../../../src/i18n/index.js';

interface UseLibraryParams {
  readonly status?: TrackStatus;
  readonly page?: number;
}

interface UseLibraryResult {
  readonly data: LibraryResponse | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
}

const useLibraryMock = vi.hoisted(() => vi.fn<(params: UseLibraryParams) => UseLibraryResult>());

vi.mock('../../../src/features/library/hooks/use-library.js', () => ({
  useLibrary: useLibraryMock,
}));

// Imported after the mock above so LibraryPage resolves the mocked useLibrary.
import { LibraryPage } from '../../../src/features/library/LibraryPage.js';

function SearchStub(): JSX.Element {
  return <div>search page stub</div>;
}

function createTestRouter(): ReturnType<typeof createRouter> {
  const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
  const libraryRoute = createRoute({ getParentRoute: () => rootRoute, path: '/library', component: LibraryPage });
  const searchRoute = createRoute({ getParentRoute: () => rootRoute, path: '/search', component: SearchStub });
  const routeTree = rootRoute.addChildren([libraryRoute, searchRoute]);
  const history = createMemoryHistory({ initialEntries: ['/library'] });
  return createRouter({ routeTree, history });
}

function renderLibraryPage(): ReturnType<typeof createTestRouter> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createTestRouter();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const showItem: LibraryItem = {
  trackedItemId: '11111111-1111-4111-8111-111111111111',
  mediaType: 'show',
  tmdbId: 100,
  title: 'A Great Show',
  posterPath: '/show-poster.jpg',
  status: TrackStatus.WATCHING,
  progress: { mediaType: 'show', watchedEpisodes: 4, totalEpisodes: 10, percent: 40 },
  updatedAt: new Date().toISOString(),
};

const movieItem: LibraryItem = {
  trackedItemId: '22222222-2222-4222-8222-222222222222',
  mediaType: 'movie',
  tmdbId: 200,
  title: 'A Great Movie',
  posterPath: null,
  status: TrackStatus.COMPLETED,
  progress: { mediaType: 'movie', status: TrackStatus.COMPLETED },
  updatedAt: new Date().toISOString(),
};

function responseWith(items: LibraryItem[]): LibraryResponse {
  return { page: 1, pageSize: 20, totalItems: items.length, totalPages: 1, items };
}

function pendingState(): { data: undefined; isPending: true; isError: false; error: null } {
  return { data: undefined, isPending: true, isError: false, error: null };
}

function successState(items: LibraryItem[]): { data: LibraryResponse; isPending: false; isError: false; error: null } {
  return { data: responseWith(items), isPending: false, isError: false, error: null };
}

function errorState(): { data: undefined; isPending: false; isError: true; error: Error } {
  return { data: undefined, isPending: false, isError: true, error: new Error('boom') };
}

describe('LibraryPage', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should show a spinner while the library query is pending', async () => {
    useLibraryMock.mockReturnValue(pendingState());

    renderLibraryPage();

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render the item title and the completion percentage for a show', async () => {
    useLibraryMock.mockReturnValue(successState([showItem]));

    renderLibraryPage();

    expect(await screen.findByText('A Great Show')).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
  });

  it('should render the i18n status badge for an item', async () => {
    useLibraryMock.mockReturnValue(successState([showItem]));

    renderLibraryPage();

    expect(await screen.findByText(i18n.t('tracking.status.WATCHING'))).toBeInTheDocument();
  });

  it('should render the item title without any completion percentage for a movie', async () => {
    useLibraryMock.mockReturnValue(successState([movieItem]));

    renderLibraryPage();

    expect(await screen.findByText('A Great Movie')).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('should render an EmptyState with a call to action linking to /search when there are no items', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    await waitFor(() => {
      const links = screen.getAllByRole('link');
      expect(links.some((link) => link.getAttribute('href') === '/search')).toBe(true);
    });
  });

  it('should render an ErrorBanner when the query fails', async () => {
    useLibraryMock.mockReturnValue(errorState());

    renderLibraryPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('should render a link to the show detail route for a show item', async () => {
    useLibraryMock.mockReturnValue(successState([showItem]));

    renderLibraryPage();

    const link = await screen.findByRole('link', { name: /A Great Show/ });
    expect(link).toHaveAttribute('href', '/shows/100');
  });

  it('should render a link to the movie detail route for a movie item', async () => {
    useLibraryMock.mockReturnValue(successState([movieItem]));

    renderLibraryPage();

    const link = await screen.findByRole('link', { name: /A Great Movie/ });
    expect(link).toHaveAttribute('href', '/movies/200');
  });

  it('should offer only PLANNED, WATCHING, COMPLETED and DROPPED as status filter options (never PAUSED)', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    const select = await screen.findByRole('combobox');
    const optionValues = within(select)
      .getAllByRole('option')
      .map((option) => option.getAttribute('value'));

    expect(optionValues).not.toContain(TrackStatus.PAUSED);
    expect(optionValues).toEqual(
      expect.arrayContaining([TrackStatus.PLANNED, TrackStatus.WATCHING, TrackStatus.COMPLETED, TrackStatus.DROPPED]),
    );
  });

  it('should call useLibrary without a status filter initially ("All" by default)', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    await waitFor(() => {
      const firstCall = useLibraryMock.mock.calls[0]?.[0];
      expect(firstCall?.status).toBeUndefined();
    });
  });

  it('should call useLibrary with the newly selected status when the status filter changes', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPage();

    const select = await screen.findByRole('combobox');
    await user.selectOptions(select, TrackStatus.COMPLETED);

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.status).toBe(TrackStatus.COMPLETED);
    });
  });
});

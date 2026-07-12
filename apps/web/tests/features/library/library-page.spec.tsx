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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type LibraryItem, type LibraryResponse } from '@arcatv/shared';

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
  // effectiveStatus mirrors status here (nothing to derive) — required field
  // of the shared LibraryItem contract (derived "Terminé" status feature).
  effectiveStatus: TrackStatus.WATCHING,
  // Required field of the extended LibraryItem contract (library overhaul v2);
  // neutral default since no test below asserts on the rating value.
  rating: null,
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
  effectiveStatus: TrackStatus.COMPLETED,
  rating: null,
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

    const select = await screen.findByRole('combobox', { name: i18n.t('library.filterLabel') });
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

    const select = await screen.findByRole('combobox', { name: i18n.t('library.filterLabel') });
    await user.selectOptions(select, TrackStatus.COMPLETED);

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.status).toBe(TrackStatus.COMPLETED);
    });
  });
});

/**
 * RED phase — Library pagination.
 *
 * BUG under repair: LibraryPage renders only `data.items` (the first page of
 * 20 = DEFAULT_LIBRARY_PAGE_SIZE) with NO pagination control, so a user with,
 * say, 185 tracked shows can only ever see ~20 of them. The hook already takes
 * a `page` param and the backend already returns `page`/`totalPages`; the fix
 * is a `page` state on LibraryPage wired to a <Pagination> control.
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — LibraryPage changes required:
 *
 *   1. Hold a `page` state (useState<number>(1)) and pass it to the hook:
 *        useLibrary(status === undefined ? { page } : { status, page })
 *      (Keep the existing "omit status when 'All'" behaviour; just add page.)
 *
 *   2. Render the generic <Pagination page={data.page} totalPages={data.totalPages}
 *      onPageChange={setPage} /> below the grid, on the SUCCESS branch only.
 *      Pagination itself renders nothing when totalPages <= 1 (see
 *      components/ui/pagination.spec.tsx), so no extra guard is needed here.
 *
 *   3. RESET page to 1 whenever the status filter changes — otherwise a user
 *      on page 8 of "all" who filters to a status with only 2 pages would land
 *      out of bounds. Do this in the status change handler (setStatus(next);
 *      setPage(1)), NOT in a render-time effect.
 *
 *   4. RECOMMENDED (optional, UX only — does NOT affect these tests): add
 *      `placeholderData: keepPreviousData` (TanStack Query v5, imported from
 *      '@tanstack/react-query') to useLibrary so switching pages keeps the
 *      previous page's items visible instead of flashing the Spinner between
 *      pages. Safe to add: these tests mock useLibrary and never assert a
 *      pending flash.
 *
 * Testable-navigation approach: useLibraryMock is given a mockImplementation
 * that DERIVES its returned `page` from the params it receives, against a
 * fixed totalPages. So when LibraryPage bumps its page state and re-invokes
 * the hook, the mock reflects the new page — letting us assert both the
 * params passed to useLibrary AND the updated on-screen page indicator.
 * ────────────────────────────────────────────────────────────────────────
 */
describe('LibraryPage — pagination', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  function pagedState(
    page: number,
    totalPages: number,
    items: readonly LibraryItem[] = [showItem],
  ): UseLibraryResult {
    return {
      data: { page, pageSize: 20, totalItems: totalPages * 20, totalPages, items: [...items] },
      isPending: false,
      isError: false,
      error: null,
    };
  }

  const nextName = i18n.t('common.pagination.next');
  const previousName = i18n.t('common.pagination.previous');

  it('should request page 1 from useLibrary by default', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));

    renderLibraryPage();

    await waitFor(() => {
      expect(useLibraryMock.mock.calls[0]?.[0]?.page).toBe(1);
    });
  });

  it('should render pagination controls with the current page indicator when there are multiple pages', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));

    renderLibraryPage();

    expect(
      await screen.findByText(i18n.t('common.pagination.pageIndicator', { page: 1, total: 10 })),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: nextName })).toBeInTheDocument();
  });

  it('should request the next page and advance the indicator when Next is clicked', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = userEvent.setup();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: nextName }));

    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });
    expect(
      await screen.findByText(i18n.t('common.pagination.pageIndicator', { page: 2, total: 10 })),
    ).toBeInTheDocument();
  });

  it('should reset to page 1 when the status filter changes', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = userEvent.setup();

    renderLibraryPage();

    // Advance to page 2 first…
    await user.click(await screen.findByRole('button', { name: nextName }));
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });

    // …then change the status filter: page must snap back to 1 so we never
    // land on an out-of-bounds page of a smaller filtered result set.
    await user.selectOptions(await screen.findByRole('combobox', { name: i18n.t('library.filterLabel') }), TrackStatus.COMPLETED);

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.status).toBe(TrackStatus.COMPLETED);
      expect(lastCall?.page).toBe(1);
    });
  });

  it('should not render pagination controls when there is only a single page', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 1));

    renderLibraryPage();

    expect(await screen.findByText('A Great Show')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: nextName })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: previousName })).not.toBeInTheDocument();
  });

  it('should render the EmptyState and no pagination controls when the library is empty', async () => {
    useLibraryMock.mockImplementation(() => pagedState(1, 0, []));

    renderLibraryPage();

    await waitFor(() => {
      const links = screen.getAllByRole('link');
      expect(links.some((link) => link.getAttribute('href') === '/search')).toBe(true);
    });
    expect(screen.queryByRole('button', { name: nextName })).not.toBeInTheDocument();
  });
});

/**
 * RED phase — Tranche 4 (UI Library v2 controls): mediaType + ratingMin filters.
 *
 * Production code under test does not exist yet: LibraryPage renders no
 * media-type selector and no minimum-rating selector, so every
 * `screen.findByRole('combobox', { name: ... })` lookup below fails to find
 * its element (timeout) — RED by construction, not by a failed assertion on
 * an existing element.
 *
 * Design decisions baked into these tests (for the Green-phase developer):
 *
 *   - Media type filter: a native <select> (role "combobox"), accessible name
 *     `library.mediaTypeFilterLabel`. Options: "" (all — key
 *     `library.mediaTypeAll`), "show" (reuse the existing `media.type.show`
 *     key), "movie" (reuse `media.type.movie`). Selecting "all" OMITS
 *     `mediaType` from the params object passed to useLibrary (`undefined`),
 *     mirroring the existing status filter's "All" behaviour. Any other
 *     value is forwarded as-is (string values 'show'/'movie' already match
 *     `TrackedItemMediaType`, no conversion needed).
 *
 *   - Rating filter: a native <select> (role "combobox"), accessible name
 *     `library.ratingFilterLabel`. Options: "" (any — key
 *     `library.ratingFilterAny`) plus "1".."10". IMPORTANT: `ratingMin` MUST
 *     be forwarded to useLibrary as a NUMBER, not the raw string select
 *     value — the assertions below use `.toBe(7)`, which fails against the
 *     string `"7"`. Selecting "" (any) omits `ratingMin` entirely.
 *
 *   - Changing either filter RESETS `page` to 1, exactly like the existing
 *     status filter (see the "LibraryPage — pagination" describe block
 *     above) — same rationale: never leave the user stranded on an
 *     out-of-bounds page of a smaller filtered result set.
 */
describe('LibraryPage — media type and rating filters', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  function pagedState(page: number, totalPages: number): UseLibraryResult {
    return {
      data: { page, pageSize: 20, totalItems: totalPages * 20, totalPages, items: [showItem] },
      isPending: false,
      isError: false,
      error: null,
    };
  }

  const nextName = i18n.t('common.pagination.next');

  it('should offer "all", "show" and "movie" as media type filter options', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.mediaTypeFilterLabel') });
    const optionValues = within(select)
      .getAllByRole('option')
      .map((option) => option.getAttribute('value'));

    expect(optionValues).toEqual(expect.arrayContaining(['', 'show', 'movie']));
  });

  it('should call useLibrary without a mediaType filter initially ("All" by default)', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    await waitFor(() => {
      const firstCall = useLibraryMock.mock.calls[0]?.[0];
      expect(firstCall?.mediaType).toBeUndefined();
    });
  });

  it('should call useLibrary with mediaType: "movie" when "movie" is selected', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.mediaTypeFilterLabel') });
    await user.selectOptions(select, 'movie');

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.mediaType).toBe('movie');
    });
  });

  it('should call useLibrary without a mediaType filter again after selecting "movie" then "all"', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.mediaTypeFilterLabel') });
    await user.selectOptions(select, 'movie');
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.mediaType).toBe('movie');
    });

    await user.selectOptions(select, '');

    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.mediaType).toBeUndefined();
    });
  });

  it('should offer "any" plus 1..10 as rating filter options', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.ratingFilterLabel') });
    const optionValues = within(select)
      .getAllByRole('option')
      .map((option) => option.getAttribute('value'));

    expect(optionValues).toEqual(
      expect.arrayContaining(['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']),
    );
  });

  it('should call useLibrary without a ratingMin filter initially ("Any" by default)', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    await waitFor(() => {
      const firstCall = useLibraryMock.mock.calls[0]?.[0];
      expect(firstCall?.ratingMin).toBeUndefined();
    });
  });

  it('should call useLibrary with ratingMin: 7 (a number) when "7" is selected', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.ratingFilterLabel') });
    await user.selectOptions(select, '7');

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.ratingMin).toBe(7);
    });
  });

  it('should call useLibrary without a ratingMin filter again after selecting "7" then "any"', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.ratingFilterLabel') });
    await user.selectOptions(select, '7');
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.ratingMin).toBe(7);
    });

    await user.selectOptions(select, '');

    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.ratingMin).toBeUndefined();
    });
  });

  it('should reset to page 1 when the media type filter changes', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = userEvent.setup();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: nextName }));
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });

    const select = await screen.findByRole('combobox', { name: i18n.t('library.mediaTypeFilterLabel') });
    await user.selectOptions(select, 'movie');

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.mediaType).toBe('movie');
      expect(lastCall?.page).toBe(1);
    });
  });

  it('should reset to page 1 when the rating filter changes', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = userEvent.setup();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: nextName }));
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });

    const select = await screen.findByRole('combobox', { name: i18n.t('library.ratingFilterLabel') });
    await user.selectOptions(select, '7');

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.ratingMin).toBe(7);
      expect(lastCall?.page).toBe(1);
    });
  });
});

/**
 * RED phase — Tranche 5 (UI Library v2 controls): sort + order.
 *
 * Production code under test does not exist yet: LibraryPage renders no sort
 * selector and no order selector — every `screen.findByRole('combobox', {
 * name: ... })` below fails to find its element. RED by construction.
 *
 * Design decision made here (explicitly chosen and tested, per the task
 * brief's request to pick one option and be consistent): on first render,
 * BEFORE the user interacts with either selector, LibraryPage does NOT force
 * `sort`/`order` into the params passed to useLibrary — both stay
 * `undefined`, letting the backend apply its own defaults
 * (`updatedAt`/`desc` — see DEFAULT_LIBRARY_SORT / DEFAULT_LIBRARY_SORT_ORDER
 * in packages/shared/src/contracts/tracking.contract.ts). Only once the user
 * explicitly picks a value does LibraryPage start forwarding it. This means
 * each <select> needs its own neutral/unset option (value ""), distinct from
 * every real sort/order value, selected by default.
 *
 *   - Sort selector: role "combobox", accessible name `library.sortLabel`.
 *     Options: "" (unset, key `library.sort.default`), "title", "rating",
 *     "progress", "updatedAt", "addedAt" (keys `library.sort.<value>`,
 *     matching `librarySortSchema` in tracking.contract.ts exactly — do not
 *     rename or reorder the enum values here).
 *   - Order selector: role "combobox", accessible name `library.orderLabel`.
 *     Options: "" (unset, key `library.order.default`), "asc", "desc" (keys
 *     `library.order.asc` / `library.order.desc`).
 *   - Changing either selector RESETS `page` to 1, same as every other filter.
 */
describe('LibraryPage — sort and order', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  function pagedState(page: number, totalPages: number): UseLibraryResult {
    return {
      data: { page, pageSize: 20, totalItems: totalPages * 20, totalPages, items: [showItem] },
      isPending: false,
      isError: false,
      error: null,
    };
  }

  const nextName = i18n.t('common.pagination.next');

  it('should offer the five library sort keys plus a default/unset option', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.sortLabel') });
    const optionValues = within(select)
      .getAllByRole('option')
      .map((option) => option.getAttribute('value'));

    expect(optionValues).toEqual(
      expect.arrayContaining(['', 'title', 'rating', 'progress', 'updatedAt', 'addedAt']),
    );
  });

  it('should offer asc/desc plus a default/unset option for order', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.orderLabel') });
    const optionValues = within(select)
      .getAllByRole('option')
      .map((option) => option.getAttribute('value'));

    expect(optionValues).toEqual(expect.arrayContaining(['', 'asc', 'desc']));
  });

  it('should call useLibrary without sort or order on first render (letting the backend default apply)', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    await waitFor(() => {
      const firstCall = useLibraryMock.mock.calls[0]?.[0];
      expect(firstCall?.sort).toBeUndefined();
      expect(firstCall?.order).toBeUndefined();
    });
  });

  it('should call useLibrary with the selected sort key', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.sortLabel') });
    await user.selectOptions(select, 'rating');

    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.sort).toBe('rating');
    });
  });

  it('should call useLibrary with the selected order', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPage();

    const select = await screen.findByRole('combobox', { name: i18n.t('library.orderLabel') });
    await user.selectOptions(select, 'asc');

    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.order).toBe('asc');
    });
  });

  it('should reset to page 1 when the sort key changes', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = userEvent.setup();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: nextName }));
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });

    const select = await screen.findByRole('combobox', { name: i18n.t('library.sortLabel') });
    await user.selectOptions(select, 'rating');

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.sort).toBe('rating');
      expect(lastCall?.page).toBe(1);
    });
  });

  it('should reset to page 1 when the order changes', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = userEvent.setup();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: nextName }));
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });

    const select = await screen.findByRole('combobox', { name: i18n.t('library.orderLabel') });
    await user.selectOptions(select, 'asc');

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.order).toBe('asc');
      expect(lastCall?.page).toBe(1);
    });
  });
});

/**
 * RED phase — Tranche 6 (UI Library v2 controls): debounced search bar.
 *
 * Production code under test does not exist yet: LibraryPage renders no
 * search input at all — `screen.findByRole('searchbox', { name: ... })`
 * fails to find its element below. RED by construction.
 *
 * Design decisions (for the Green-phase developer):
 *
 *   - Reuse the exact debounce pattern already proven in
 *     src/features/search/SearchPage.tsx (`useDebouncedValue`,
 *     `DEBOUNCE_MS = 300`) — extract it to a shared module or duplicate it
 *     locally, either satisfies these tests since they only observe the
 *     resulting timing behaviour, not its implementation.
 *   - The field is a native `<input type="search">` rendered via the
 *     existing `Field` component (role "searchbox" — see
 *     src/components/ui/Field.tsx / Input.tsx, same convention as
 *     `SearchBar`'s `search.inputLabel`), accessible name
 *     `library.searchLabel`.
 *   - `search` is forwarded to useLibrary TRIMMED, and ONLY once the
 *     debounce window has elapsed — never on every keystroke (see the first
 *     test below).
 *   - An empty (or whitespace-only) query OMITS `search` entirely
 *     (`undefined`), mirroring `libraryQuerySchema.search`'s own
 *     `.trim().min(1)` constraint — a blank filter is not a filter.
 *   - Changing the search resets `page` to 1, same as every other filter,
 *     once the debounce has elapsed.
 *
 * Timer strategy: identical to
 * tests/features/search/search-page.spec.tsx — `vi.useFakeTimers()` +
 * `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })` so
 * user-event's own internal waits can progress fake time without
 * deadlocking, then an explicit `await vi.advanceTimersByTimeAsync(300)` to
 * fire the debounce timer before asserting on the params useLibrary was
 * called with.
 *
 * NOTE: unlike SearchPage, LibraryPage is rendered through a RouterProvider
 * (see `renderLibraryPage()` above), whose initial route resolution is
 * asynchronous. These tests have not been run yet (RED phase — no
 * production code exists), so if fake timers turn out to stall that initial
 * resolution in practice, the Green-phase developer may need to await the
 * first `findBy*` under real timers before calling `vi.useFakeTimers()`, or
 * confirm (as SearchPage's own suite already does elsewhere in this
 * codebase) that RTL's `findBy*`/`waitFor` resolve via DOM mutation
 * observation rather than only via faked timers.
 */
describe('LibraryPage — search bar (debounced)', () => {
  beforeEach(() => {
    useLibraryMock.mockReturnValue(successState([]));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  function setupUser(): ReturnType<typeof userEvent.setup> {
    return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  }

  function pagedState(page: number, totalPages: number): UseLibraryResult {
    return {
      data: { page, pageSize: 20, totalItems: totalPages * 20, totalPages, items: [showItem] },
      isPending: false,
      isError: false,
      error: null,
    };
  }

  it('should not call useLibrary with the typed search text before the debounce elapses', async () => {
    const user = setupUser();
    renderLibraryPage();

    const input = await screen.findByRole('searchbox', { name: i18n.t('library.searchLabel') });
    await user.type(input, 'thrones');

    expect(useLibraryMock).not.toHaveBeenCalledWith(expect.objectContaining({ search: 'thrones' }));
  });

  it('should call useLibrary with the trimmed search text once the debounce elapses', async () => {
    const user = setupUser();
    renderLibraryPage();

    const input = await screen.findByRole('searchbox', { name: i18n.t('library.searchLabel') });
    await user.type(input, '  thrones  ');

    await vi.advanceTimersByTimeAsync(300);

    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.search).toBe('thrones');
    });
  });

  it('should call useLibrary without a search filter when the field is emptied', async () => {
    const user = setupUser();
    renderLibraryPage();

    const input = await screen.findByRole('searchbox', { name: i18n.t('library.searchLabel') });
    await user.type(input, 'thrones');
    await vi.advanceTimersByTimeAsync(300);
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.search).toBe('thrones');
    });

    await user.clear(input);
    await vi.advanceTimersByTimeAsync(300);

    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.search).toBeUndefined();
    });
  });

  it('should reset to page 1 once the debounced search changes', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = setupUser();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: i18n.t('common.pagination.next') }));
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });

    const input = await screen.findByRole('searchbox', { name: i18n.t('library.searchLabel') });
    await user.type(input, 'thrones');
    await vi.advanceTimersByTimeAsync(300);

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.search).toBe('thrones');
      expect(lastCall?.page).toBe(1);
    });
  });
});

/**
 * RED phase — E3 (Library grid/list view toggle).
 *
 * Production code under test does not exist yet:
 *   - LibraryPage renders no grid/list toggle control at all, so every
 *     `screen.findByRole('button', { name: i18n.t('library.viewGrid') | ... })`
 *     lookup below fails to find its element (timeout) — RED by construction.
 *   - `src/features/library/components/LibraryList.tsx` (LibraryList +
 *     LibraryListItem) does not exist yet — see library-list.spec.tsx for its
 *     isolated, field-by-field spec.
 *   - The `library.viewGrid` / `library.viewList` / `library.viewToggleLabel`
 *     i18n keys do not exist yet in src/i18n/locales/{fr,en}.json. Per the
 *     tdd-writer mandate these locale files (under src/) are NOT edited here;
 *     the exact fr/en strings to add are handed back in the accompanying
 *     report for the Green-phase developer:
 *       library.viewGrid        fr "Grille"    en "Grid"
 *       library.viewList        fr "Liste"     en "List"
 *       library.viewToggleLabel fr "Affichage" en "View"
 *     Until those keys exist, i18n.t() falls back to returning the raw key
 *     itself, which is fine here: these tests always resolve the expected
 *     name through i18n.t(), so they stay correct once real strings land.
 *
 * Design decisions baked into these tests (for the Green-phase developer):
 *
 *   - Two `<button>` elements (already `role="button"` natively), wrapped in
 *     a container with `role="group"` and an accessible name of
 *     `library.viewToggleLabel`. Each button's accessible name is
 *     `library.viewGrid` / `library.viewList` (text content or `aria-label`
 *     if icon-only).
 *   - Both buttons carry `aria-pressed` reflecting the CURRENT mode. On
 *     first render: grid button `aria-pressed="true"`, list button
 *     `aria-pressed="false"` — grid is the default view.
 *   - View mode is local component state (`useState<'grid' | 'list'>('grid')`),
 *     NOT URL-synced (tracked debt) and NOT forwarded to useLibrary —
 *     switching views must never change the params object passed to the
 *     hook (no page reset, no filter reset, in either direction).
 *   - "grid" mode renders the existing `LibraryGrid` UNCHANGED: still a
 *     plain `<div className="grid ...">`, with NO `role="list"` /
 *     `"listitem"` anywhere — these tests rely on that absence to prove grid
 *     mode is active.
 *   - "list" mode renders the new `LibraryList` component instead of
 *     `LibraryGrid`: a container with `role="list"` whose children are
 *     `role="listitem"` rows (one per item).
 *   - "list" mode must still show the EmptyState (with its `/search` CTA
 *     link) when there are no items, exactly like grid mode does today.
 */
describe('LibraryPage — grid/list view toggle', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  function pagedState(
    page: number,
    totalPages: number,
    items: readonly LibraryItem[] = [showItem],
  ): UseLibraryResult {
    return {
      data: { page, pageSize: 20, totalItems: totalPages * 20, totalPages, items: [...items] },
      isPending: false,
      isError: false,
      error: null,
    };
  }

  const gridButtonName = i18n.t('library.viewGrid');
  const listButtonName = i18n.t('library.viewList');
  const nextName = i18n.t('common.pagination.next');

  it('should render the view toggle group with an accessible name', async () => {
    useLibraryMock.mockReturnValue(successState([showItem]));

    renderLibraryPage();

    expect(await screen.findByRole('group', { name: i18n.t('library.viewToggleLabel') })).toBeInTheDocument();
  });

  it('should render both a grid toggle button and a list toggle button', async () => {
    useLibraryMock.mockReturnValue(successState([showItem]));

    renderLibraryPage();

    expect(await screen.findByRole('button', { name: gridButtonName })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: listButtonName })).toBeInTheDocument();
  });

  it('should default to grid view: grid button pressed, list button not pressed', async () => {
    useLibraryMock.mockReturnValue(successState([showItem]));

    renderLibraryPage();

    const gridButton = await screen.findByRole('button', { name: gridButtonName });
    const listButton = screen.getByRole('button', { name: listButtonName });

    expect(gridButton).toHaveAttribute('aria-pressed', 'true');
    expect(listButton).toHaveAttribute('aria-pressed', 'false');
  });

  it('should render items in a grid structure (no listitem role) on first render', async () => {
    useLibraryMock.mockReturnValue(successState([showItem, movieItem]));

    renderLibraryPage();

    expect(await screen.findByText('A Great Show')).toBeInTheDocument();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('should switch aria-pressed and render items as rows when the list button is clicked', async () => {
    useLibraryMock.mockReturnValue(successState([showItem, movieItem]));
    const user = userEvent.setup();

    renderLibraryPage();
    await screen.findByText('A Great Show');

    await user.click(screen.getByRole('button', { name: listButtonName }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: listButtonName })).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByRole('button', { name: gridButtonName })).toHaveAttribute('aria-pressed', 'false');
    expect(await screen.findAllByRole('listitem')).toHaveLength(2);
  });

  it('should switch back to a grid structure when the grid button is clicked again', async () => {
    useLibraryMock.mockReturnValue(successState([showItem]));
    const user = userEvent.setup();

    renderLibraryPage();
    await screen.findByText('A Great Show');

    await user.click(screen.getByRole('button', { name: listButtonName }));
    await waitFor(() => {
      expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0);
    });

    await user.click(screen.getByRole('button', { name: gridButtonName }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: gridButtonName })).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByRole('button', { name: listButtonName })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('should not reset the current page when switching to list view', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = userEvent.setup();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: nextName }));
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });

    await user.click(screen.getByRole('button', { name: listButtonName }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: listButtonName })).toHaveAttribute('aria-pressed', 'true');
    });
    expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
  });

  it('should not clear the media type filter when switching to list view', async () => {
    useLibraryMock.mockReturnValue(successState([showItem]));
    const user = userEvent.setup();

    renderLibraryPage();

    const mediaTypeSelect = await screen.findByRole('combobox', { name: i18n.t('library.mediaTypeFilterLabel') });
    await user.selectOptions(mediaTypeSelect, 'movie');
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.mediaType).toBe('movie');
    });

    await user.click(screen.getByRole('button', { name: listButtonName }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: listButtonName })).toHaveAttribute('aria-pressed', 'true');
    });
    expect(useLibraryMock.mock.calls.at(-1)?.[0]?.mediaType).toBe('movie');
  });

  it('should not reset the page when switching back to grid view either', async () => {
    useLibraryMock.mockImplementation((params) => pagedState(params.page ?? 1, 10));
    const user = userEvent.setup();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: nextName }));
    await waitFor(() => {
      expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
    });

    await user.click(screen.getByRole('button', { name: listButtonName }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: listButtonName })).toHaveAttribute('aria-pressed', 'true');
    });

    await user.click(screen.getByRole('button', { name: gridButtonName }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: gridButtonName })).toHaveAttribute('aria-pressed', 'true');
    });
    expect(useLibraryMock.mock.calls.at(-1)?.[0]?.page).toBe(2);
  });

  it('should render the EmptyState CTA link to /search in list view too, when there are no items', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPage();

    await user.click(await screen.findByRole('button', { name: listButtonName }));

    await waitFor(() => {
      const links = screen.getAllByRole('link');
      expect(links.some((link) => link.getAttribute('href') === '/search')).toBe(true);
    });
  });
});

/**
 * RED phase — mobile bottom navigation bar (TV Time style): new
 * `initialMediaType` prop on LibraryPage, used by the new `/shows` and
 * `/movies` routes to render a pre-filtered library.
 *
 * Production code under test does not exist yet: `LibraryPage` currently
 * takes no props at all, so passing `initialMediaType` below is silently
 * ignored by the current implementation — the mocked `useLibrary`'s first
 * call still has `mediaType: undefined`, failing the `.toBe('movie')` /
 * `.toBe('show')` assertions. RED by a real (failing) assertion, not a
 * module-resolution error.
 *
 * Contract asserted here: `initialMediaType` only SEEDS the filter's
 * initial state (first render) — the user must still be able to change it
 * afterwards via the existing media type <select>, and omitting the prop
 * entirely must preserve the current no-filter-by-default behaviour (see
 * "should call useLibrary without a mediaType filter initially" in the
 * "LibraryPage — media type and rating filters" describe block above,
 * which must keep passing unmodified).
 */
describe('LibraryPage — initialMediaType prop', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  function renderLibraryPageWithInitialMediaType(initialMediaType: 'show' | 'movie') {
    const rootRoute = createRootRoute({ component: (): JSX.Element => <Outlet /> });
    const libraryRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/library',
      component: (): JSX.Element => <LibraryPage initialMediaType={initialMediaType} />,
    });
    const searchRoute = createRoute({ getParentRoute: () => rootRoute, path: '/search', component: SearchStub });
    const routeTree = rootRoute.addChildren([libraryRoute, searchRoute]);
    const history = createMemoryHistory({ initialEntries: ['/library'] });
    const router = createRouter({ routeTree, history });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    return router;
  }

  it('should call useLibrary with mediaType: "movie" on first render when initialMediaType="movie" is passed', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPageWithInitialMediaType('movie');

    await waitFor(() => {
      const firstCall = useLibraryMock.mock.calls[0]?.[0];
      expect(firstCall?.mediaType).toBe('movie');
    });
  });

  it('should call useLibrary with mediaType: "show" on first render when initialMediaType="show" is passed', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPageWithInitialMediaType('show');

    await waitFor(() => {
      const firstCall = useLibraryMock.mock.calls[0]?.[0];
      expect(firstCall?.mediaType).toBe('show');
    });
  });

  it('should keep mediaType undefined on first render when LibraryPage is used without the initialMediaType prop (no regression)', async () => {
    useLibraryMock.mockReturnValue(successState([]));

    renderLibraryPage();

    await waitFor(() => {
      const firstCall = useLibraryMock.mock.calls[0]?.[0];
      expect(firstCall?.mediaType).toBeUndefined();
    });
  });

  it('should still allow the user to change the media type filter away from the seeded "movie" value', async () => {
    useLibraryMock.mockReturnValue(successState([]));
    const user = userEvent.setup();

    renderLibraryPageWithInitialMediaType('movie');

    const select = await screen.findByRole('combobox', { name: i18n.t('library.mediaTypeFilterLabel') });
    await waitFor(() => {
      expect(select).toHaveValue('movie');
    });

    await user.selectOptions(select, 'show');

    await waitFor(() => {
      const lastCall = useLibraryMock.mock.calls.at(-1)?.[0];
      expect(lastCall?.mediaType).toBe('show');
    });
  });
});

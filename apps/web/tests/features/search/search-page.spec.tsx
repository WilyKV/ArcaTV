/**
 * RED phase — T4a (Module C, front, catalog search).
 *
 * Production code under test does not exist yet:
 *   - src/features/search/SearchPage.tsx
 *   - the `search.emptyPrompt` / `search.noResults` i18n keys (`errors.generic`
 *     already exists and is reused for the error state, same as LibraryPage)
 *
 * Mocking strategy: mock `useSearch` directly (one level above the
 * TanStack Query / network concerns already covered by
 * tests/features/search/use-search.spec.tsx and
 * tests/lib/api/catalog.api.spec.ts), mirroring
 * tests/features/library/library-page.spec.tsx. This lets each test set
 * `{ data, isPending, isError }` directly and focuses these specs on (a)
 * SearchPage's own state machine (empty prompt / spinner / results grid /
 * empty-state / error banner) and (b) the debounce + type-filter wiring
 * between SearchBar and useSearch. `MediaCard` (T4a) is NOT mocked — it is
 * exercised for real, same as LibraryPage exercises the real LibraryCard,
 * so the results-grid tests only pass once both SearchPage and MediaCard
 * exist.
 *
 * Debounce testing strategy (documented per instructions): the component is
 * expected to wait ~300ms of typing inactivity before forwarding the query
 * to `useSearch`. We use `vi.useFakeTimers()` for the whole suite plus
 * `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })` so
 * user-event's own internal waits (between keystrokes, etc.) can progress
 * fake time without deadlocking. After typing, we explicitly
 * `await vi.advanceTimersByTimeAsync(300)` to fire the debounce timer, then
 * assert on the (now-updated) params `useSearch` was called with. Selecting
 * a different type is treated as an immediate (non-debounced) filter change
 * — only the free-text query is debounced — so no extra timer advance is
 * needed after `selectOptions`.
 *
 * No router wrapper is needed here: SearchPage renders no navigable link
 * itself (MediaCard's links are covered by tests/components/media-card.spec.tsx).
 * A QueryClientProvider wrapper is still required because `useSearch` is a
 * `useQuery`-based hook, even though it's mocked — TanStack Query's own
 * internals still expect a `QueryClient` in context.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MediaType, type CatalogDiscoverResponse, type SearchCatalogResult } from '@arcatv/shared';

interface UseSearchParams {
  readonly query: string;
  readonly type?: 'all' | 'show' | 'movie';
  readonly page?: number;
}

interface UseSearchResult {
  readonly data: SearchCatalogResult | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
}

interface UseDiscoverResult {
  readonly data: CatalogDiscoverResponse | undefined;
  readonly isPending: boolean;
}

const useSearchMock = vi.hoisted(() => vi.fn<(params: UseSearchParams) => UseSearchResult>());
const useTrendingMock = vi.hoisted(() => vi.fn<() => UseDiscoverResult>());
const useRecommendationsMock = vi.hoisted(() => vi.fn<() => UseDiscoverResult>());

vi.mock('../../../src/features/search/hooks/use-search.js', () => ({
  useSearch: useSearchMock,
}));

vi.mock('../../../src/features/search/hooks/use-discover.js', () => ({
  useTrending: useTrendingMock,
  useRecommendations: useRecommendationsMock,
}));

function discoverState(results: CatalogDiscoverResponse['results'] = []): UseDiscoverResult {
  return { data: { results }, isPending: false };
}

// Imported after the mock above so SearchPage resolves the mocked useSearch.
import { SearchPage } from '../../../src/features/search/SearchPage.js';
import i18n from '../../../src/i18n/index.js';

function idleState(): UseSearchResult {
  return { data: undefined, isPending: false, isError: false };
}

function pendingState(): UseSearchResult {
  return { data: undefined, isPending: true, isError: false };
}

function successState(result: SearchCatalogResult): UseSearchResult {
  return { data: result, isPending: false, isError: false };
}

function errorState(): UseSearchResult {
  return { data: undefined, isPending: false, isError: true };
}

const oneResult: SearchCatalogResult = {
  page: 1,
  totalPages: 1,
  totalResults: 1,
  results: [
    {
      tmdbId: 1399,
      title: 'Game of Thrones',
      originalTitle: 'Game of Thrones',
      year: 2011,
      posterPath: '/poster.jpg',
      mediaType: MediaType.SHOW,
    },
  ],
};

const zeroResults: SearchCatalogResult = { page: 1, totalPages: 0, totalResults: 0, results: [] };

function renderSearchPage(): void {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SearchPage />
    </QueryClientProvider>,
  );
}

function setupUser(): ReturnType<typeof userEvent.setup> {
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

describe('SearchPage', () => {
  beforeEach(() => {
    useSearchMock.mockReturnValue(idleState());
    useTrendingMock.mockReturnValue(discoverState());
    useRecommendationsMock.mockReturnValue(discoverState());
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('should show an invite and not query with any text when the search box is empty', () => {
    renderSearchPage();

    expect(screen.getByText(i18n.t('search.emptyPrompt'))).toBeInTheDocument();
    expect(useSearchMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ query: expect.stringMatching(/\S/) as unknown as string }),
    );
  });

  it('should debounce the typed query for ~300ms before calling useSearch', async () => {
    const user = setupUser();
    renderSearchPage();

    await user.type(screen.getByRole('searchbox'), 'thrones');

    expect(useSearchMock).not.toHaveBeenCalledWith(expect.objectContaining({ query: 'thrones' }));

    await vi.advanceTimersByTimeAsync(300);

    await waitFor(() =>
      expect(useSearchMock).toHaveBeenCalledWith(expect.objectContaining({ query: 'thrones', type: 'all' })),
    );
  });

  it('should show a spinner while the debounced search is pending', async () => {
    useSearchMock.mockReturnValue(pendingState());
    const user = setupUser();
    renderSearchPage();

    await user.type(screen.getByRole('searchbox'), 'thrones');
    await vi.advanceTimersByTimeAsync(300);

    expect(await screen.findByRole('status')).toBeInTheDocument();
  });

  it('should render a MediaCard for each result once the debounced search succeeds', async () => {
    useSearchMock.mockReturnValue(successState(oneResult));
    const user = setupUser();
    renderSearchPage();

    await user.type(screen.getByRole('searchbox'), 'thrones');
    await vi.advanceTimersByTimeAsync(300);

    expect(await screen.findByText('Game of Thrones')).toBeInTheDocument();
  });

  it('should show an EmptyState when the debounced search returns zero results for a non-empty query', async () => {
    useSearchMock.mockReturnValue(successState(zeroResults));
    const user = setupUser();
    renderSearchPage();

    await user.type(screen.getByRole('searchbox'), 'zzzzz');
    await vi.advanceTimersByTimeAsync(300);

    await waitFor(() => expect(screen.getByText(i18n.t('search.noResults'))).toBeInTheDocument());
  });

  it('should show an ErrorBanner when the search fails', async () => {
    useSearchMock.mockReturnValue(errorState());
    const user = setupUser();
    renderSearchPage();

    await user.type(screen.getByRole('searchbox'), 'thrones');
    await vi.advanceTimersByTimeAsync(300);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('should call useSearch with the newly selected type after changing the type filter', async () => {
    useSearchMock.mockReturnValue(successState(oneResult));
    const user = setupUser();
    renderSearchPage();

    await user.type(screen.getByRole('searchbox'), 'thrones');
    await vi.advanceTimersByTimeAsync(300);
    await waitFor(() => expect(useSearchMock).toHaveBeenCalledWith(expect.objectContaining({ query: 'thrones' })));

    await user.selectOptions(screen.getByRole('combobox'), 'show');

    await waitFor(() =>
      expect(useSearchMock).toHaveBeenCalledWith(expect.objectContaining({ query: 'thrones', type: 'show' })),
    );
  });

  describe('discovery sections (empty query)', () => {
    const trendingHit = {
      tmdbId: 94997,
      title: 'House of the Dragon',
      originalTitle: 'House of the Dragon',
      year: 2022,
      posterPath: '/hotd.jpg',
      mediaType: MediaType.SHOW,
    } as const;

    it('renders the trending section with its titles', () => {
      useTrendingMock.mockReturnValue(discoverState([trendingHit]));
      renderSearchPage();

      expect(screen.getByText(i18n.t('search.trending'))).toBeInTheDocument();
      expect(screen.getByText('House of the Dragon')).toBeInTheDocument();
    });

    it('hides the recommendations section when there are no recommendations', () => {
      useRecommendationsMock.mockReturnValue(discoverState([]));
      renderSearchPage();

      expect(screen.queryByText(i18n.t('search.recommendations'))).not.toBeInTheDocument();
    });

    it('shows the recommendations section when seeded from favorites', () => {
      useRecommendationsMock.mockReturnValue(discoverState([trendingHit]));
      renderSearchPage();

      expect(screen.getByText(i18n.t('search.recommendations'))).toBeInTheDocument();
    });
  });
});

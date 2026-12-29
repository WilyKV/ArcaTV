/**
 * RED phase — T4a (Module C, front, catalog search).
 *
 * Production code under test does not exist yet:
 *   - src/features/search/hooks/use-search.ts (useSearch)
 *
 * Mocking strategy: mock the `catalog.api` module (`searchCatalog`)
 * directly via `vi.mock` + `vi.hoisted`, one level below the hook under
 * test — mirrors tests/features/library/use-library.spec.tsx. This keeps
 * the hook spec focused on TanStack Query wiring (queryKey shape, the
 * `enabled` gate on an empty/whitespace-only query, queryFn invocation,
 * exposed states) independently from the network layer already covered by
 * tests/lib/api/catalog.api.spec.ts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CatalogSearchType, SearchCatalogResult } from '@arcatv/shared';

interface SearchCatalogQueryInput {
  readonly query: string;
  readonly type?: CatalogSearchType;
  readonly page?: number;
}

const catalogApiMocks = vi.hoisted(() => ({
  searchCatalog: vi.fn<(query: SearchCatalogQueryInput) => Promise<SearchCatalogResult>>(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

// Imported after the mock above so useSearch resolves the mocked searchCatalog.
import { useSearch } from '../../../src/features/search/hooks/use-search.js';
import '../../../src/i18n/index.js';

const emptyResult: SearchCatalogResult = { page: 1, totalPages: 0, totalResults: 0, results: [] };

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useSearch', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should not call searchCatalog when the query is an empty string', () => {
    renderHook(() => useSearch({ query: '' }), { wrapper: createWrapper(newQueryClient()) });

    expect(catalogApiMocks.searchCatalog).not.toHaveBeenCalled();
  });

  it('should not call searchCatalog when the query is only whitespace', () => {
    renderHook(() => useSearch({ query: '   ' }), { wrapper: createWrapper(newQueryClient()) });

    expect(catalogApiMocks.searchCatalog).not.toHaveBeenCalled();
  });

  it('should call searchCatalog with the query when it is non-empty', async () => {
    catalogApiMocks.searchCatalog.mockResolvedValue(emptyResult);

    renderHook(() => useSearch({ query: 'thrones' }), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(catalogApiMocks.searchCatalog).toHaveBeenCalledWith({ query: 'thrones', language: 'fr' }));
  });

  it('should call searchCatalog with the given type and page', async () => {
    catalogApiMocks.searchCatalog.mockResolvedValue(emptyResult);

    renderHook(() => useSearch({ query: 'thrones', type: 'show', page: 2 }), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() =>
      expect(catalogApiMocks.searchCatalog).toHaveBeenCalledWith({ query: 'thrones', type: 'show', page: 2, language: 'fr' }),
    );
  });

  it('should use a query key including the query, type and page params', async () => {
    catalogApiMocks.searchCatalog.mockResolvedValue(emptyResult);
    const queryClient = newQueryClient();

    renderHook(() => useSearch({ query: 'thrones', type: 'movie', page: 3 }), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      const query = queryClient.getQueryCache().find({
        queryKey: ['catalog', 'search', { query: 'thrones', type: 'movie', page: 3, language: 'fr' }],
      });
      expect(query).toBeDefined();
    });
  });

  it('should expose isPending while the query is in flight', () => {
    catalogApiMocks.searchCatalog.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useSearch({ query: 'thrones' }), {
      wrapper: createWrapper(newQueryClient()),
    });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data once the query succeeds', async () => {
    catalogApiMocks.searchCatalog.mockResolvedValue(emptyResult);

    const { result } = renderHook(() => useSearch({ query: 'thrones' }), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.data).toEqual(emptyResult));
  });

  it('should expose isError when the query rejects', async () => {
    catalogApiMocks.searchCatalog.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useSearch({ query: 'thrones' }), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

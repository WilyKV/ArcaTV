/**
 * RED phase — T4b (Module C, front, fiches média + ajout au suivi).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/hooks/use-show.ts (useShow)
 *
 * Mocking strategy: mock the `catalog.api` module (`getShow`) directly via
 * `vi.mock` + `vi.hoisted`, one level below the hook under test — mirrors
 * tests/features/search/use-search.spec.tsx. This keeps the hook spec
 * focused on TanStack Query wiring (queryKey shape, queryFn invocation,
 * exposed states) independently from the network layer already covered by
 * tests/lib/api/catalog.api.spec.ts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ShowAggregate } from '@bingelog/shared';

const catalogApiMocks = vi.hoisted(() => ({
  getShow: vi.fn<(tmdbId: number) => Promise<ShowAggregate>>(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

// Imported after the mock above so useShow resolves the mocked getShow.
import { useShow } from '../../../src/features/media/hooks/use-show.js';

const sampleShowAggregate: ShowAggregate = {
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
  seasons: [],
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useShow', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getShow with the given tmdbId', async () => {
    catalogApiMocks.getShow.mockResolvedValue(sampleShowAggregate);

    renderHook(() => useShow(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(catalogApiMocks.getShow).toHaveBeenCalledWith(1399));
  });

  it('should use a query key of ["catalog", "show", tmdbId]', async () => {
    catalogApiMocks.getShow.mockResolvedValue(sampleShowAggregate);
    const queryClient = newQueryClient();

    renderHook(() => useShow(1399), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient.getQueryCache().find({ queryKey: ['catalog', 'show', 1399] });
      expect(query).toBeDefined();
    });
  });

  it('should use a distinct cache entry per tmdbId', async () => {
    catalogApiMocks.getShow.mockResolvedValue(sampleShowAggregate);
    const queryClient = newQueryClient();

    renderHook(() => useShow(1399), { wrapper: createWrapper(queryClient) });
    renderHook(() => useShow(603), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(queryClient.getQueryCache().find({ queryKey: ['catalog', 'show', 1399] })).toBeDefined();
      expect(queryClient.getQueryCache().find({ queryKey: ['catalog', 'show', 603] })).toBeDefined();
    });
  });

  it('should expose isPending while the query is in flight', () => {
    catalogApiMocks.getShow.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useShow(1399), { wrapper: createWrapper(newQueryClient()) });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data once the query succeeds', async () => {
    catalogApiMocks.getShow.mockResolvedValue(sampleShowAggregate);

    const { result } = renderHook(() => useShow(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(sampleShowAggregate));
  });

  it('should expose isError when the query rejects', async () => {
    catalogApiMocks.getShow.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useShow(1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

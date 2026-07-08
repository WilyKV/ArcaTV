/**
 * RED phase — T4b (Module C, front, fiches média + ajout au suivi).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/hooks/use-movie.ts (useMovie)
 *
 * Mocking strategy: mock the `catalog.api` module (`getMovie`) directly via
 * `vi.mock` + `vi.hoisted`, mirroring use-show.spec.tsx and
 * tests/features/search/use-search.spec.tsx.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MovieAggregate } from '@bingelog/shared';

const catalogApiMocks = vi.hoisted(() => ({
  getMovie: vi.fn<(tmdbId: number) => Promise<MovieAggregate>>(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

// Imported after the mock above so useMovie resolves the mocked getMovie.
import { useMovie } from '../../../src/features/media/hooks/use-movie.js';

const sampleMovieAggregate: MovieAggregate = {
  movie: {
    tmdbId: 603,
    imdbId: 'tt0133093',
    title: 'The Matrix',
    originalTitle: 'The Matrix',
    overview: 'A computer hacker learns from mysterious rebels about the true nature of his reality.',
    posterPath: '/matrix-poster.jpg',
    releaseDate: '1999-03-30',
    runtimeMinutes: 136,
  },
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useMovie', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getMovie with the given tmdbId', async () => {
    catalogApiMocks.getMovie.mockResolvedValue(sampleMovieAggregate);

    renderHook(() => useMovie(603), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(catalogApiMocks.getMovie).toHaveBeenCalledWith(603));
  });

  it('should use a query key of ["catalog", "movie", tmdbId]', async () => {
    catalogApiMocks.getMovie.mockResolvedValue(sampleMovieAggregate);
    const queryClient = newQueryClient();

    renderHook(() => useMovie(603), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient.getQueryCache().find({ queryKey: ['catalog', 'movie', 603] });
      expect(query).toBeDefined();
    });
  });

  it('should use a distinct cache entry per tmdbId', async () => {
    catalogApiMocks.getMovie.mockResolvedValue(sampleMovieAggregate);
    const queryClient = newQueryClient();

    renderHook(() => useMovie(603), { wrapper: createWrapper(queryClient) });
    renderHook(() => useMovie(27205), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(queryClient.getQueryCache().find({ queryKey: ['catalog', 'movie', 603] })).toBeDefined();
      expect(queryClient.getQueryCache().find({ queryKey: ['catalog', 'movie', 27205] })).toBeDefined();
    });
  });

  it('should expose isPending while the query is in flight', () => {
    catalogApiMocks.getMovie.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useMovie(603), { wrapper: createWrapper(newQueryClient()) });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data once the query succeeds', async () => {
    catalogApiMocks.getMovie.mockResolvedValue(sampleMovieAggregate);

    const { result } = renderHook(() => useMovie(603), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(sampleMovieAggregate));
  });

  it('should expose isError when the query rejects', async () => {
    catalogApiMocks.getMovie.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useMovie(603), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

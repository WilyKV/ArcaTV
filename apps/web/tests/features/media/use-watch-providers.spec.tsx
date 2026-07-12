/**
 * RED phase — E5 tranche 2 (Module C, front, "Où regarder" — watch
 * providers, couche hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/hooks/use-watch-providers.ts (useWatchProviders)
 *
 * Mocking strategy: mock the `catalog.api` module (`getWatchProviders`)
 * directly via `vi.mock` + `vi.hoisted`, one level below the hook under
 * test — mirrors tests/features/media/use-show.spec.tsx /
 * use-progress.spec.tsx. This keeps the hook spec focused on TanStack Query
 * wiring (queryKey shape, the `enabled` option, queryFn invocation, exposed
 * states) independently from the network layer already covered by
 * tests/lib/api/catalog.api.spec.ts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WatchProvidersResponse } from '@bingelog/shared';

const catalogApiMocks = vi.hoisted(() => ({
  getWatchProviders: vi.fn<(mediaType: 'show' | 'movie', tmdbId: number, region?: string) => Promise<WatchProvidersResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

// Imported after the mock above so useWatchProviders resolves the mocked getWatchProviders.
import { useWatchProviders } from '../../../src/features/media/hooks/use-watch-providers.js';

const sampleWatchProviders: WatchProvidersResponse = {
  region: 'FR',
  link: 'https://www.themoviedb.org/tv/1399-watch',
  flatrate: [{ providerId: 8, name: 'Netflix', logoPath: '/netflix-logo.png' }],
  rent: [],
  buy: [],
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useWatchProviders', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getWatchProviders with the given mediaType and tmdbId when no region is given', async () => {
    catalogApiMocks.getWatchProviders.mockResolvedValue(sampleWatchProviders);

    renderHook(() => useWatchProviders('show', 1399), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(catalogApiMocks.getWatchProviders).toHaveBeenCalledWith('show', 1399, undefined));
  });

  it('should call getWatchProviders with the given region when provided', async () => {
    catalogApiMocks.getWatchProviders.mockResolvedValue(sampleWatchProviders);

    renderHook(() => useWatchProviders('movie', 603, 'US'), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(catalogApiMocks.getWatchProviders).toHaveBeenCalledWith('movie', 603, 'US'));
  });

  it('should use a query key including mediaType, tmdbId and region', async () => {
    catalogApiMocks.getWatchProviders.mockResolvedValue(sampleWatchProviders);
    const queryClient = newQueryClient();

    renderHook(() => useWatchProviders('show', 1399, 'FR'), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      const query = queryClient
        .getQueryCache()
        .find({ queryKey: ['catalog', 'watch-providers', 'show', 1399, 'FR'] });
      expect(query).toBeDefined();
    });
  });

  it('should use a distinct cache entry per (mediaType, tmdbId, region) combination', async () => {
    catalogApiMocks.getWatchProviders.mockResolvedValue(sampleWatchProviders);
    const queryClient = newQueryClient();

    renderHook(() => useWatchProviders('show', 1399, 'FR'), { wrapper: createWrapper(queryClient) });
    renderHook(() => useWatchProviders('show', 1399, 'US'), { wrapper: createWrapper(queryClient) });
    renderHook(() => useWatchProviders('movie', 603, 'FR'), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(
        queryClient.getQueryCache().find({ queryKey: ['catalog', 'watch-providers', 'show', 1399, 'FR'] }),
      ).toBeDefined();
      expect(
        queryClient.getQueryCache().find({ queryKey: ['catalog', 'watch-providers', 'show', 1399, 'US'] }),
      ).toBeDefined();
      expect(
        queryClient.getQueryCache().find({ queryKey: ['catalog', 'watch-providers', 'movie', 603, 'FR'] }),
      ).toBeDefined();
    });
  });

  it('should expose isPending while the query is in flight', () => {
    catalogApiMocks.getWatchProviders.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useWatchProviders('show', 1399), {
      wrapper: createWrapper(newQueryClient()),
    });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data once the query succeeds', async () => {
    catalogApiMocks.getWatchProviders.mockResolvedValue(sampleWatchProviders);

    const { result } = renderHook(() => useWatchProviders('show', 1399), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.data).toEqual(sampleWatchProviders));
  });

  it('should expose isError when the query rejects', async () => {
    catalogApiMocks.getWatchProviders.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useWatchProviders('show', 1399), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('should not call getWatchProviders when tmdbId is undefined', () => {
    renderHook(() => useWatchProviders('show', undefined), { wrapper: createWrapper(newQueryClient()) });

    expect(catalogApiMocks.getWatchProviders).not.toHaveBeenCalled();
  });

  it('should report the query as disabled (not pending) when tmdbId is undefined', () => {
    const { result } = renderHook(() => useWatchProviders('show', undefined), {
      wrapper: createWrapper(newQueryClient()),
    });

    expect(result.current.isPending).toBe(true);
    expect(result.current.fetchStatus).toBe('idle');
  });

  it('should call getWatchProviders once tmdbId becomes defined', async () => {
    catalogApiMocks.getWatchProviders.mockResolvedValue(sampleWatchProviders);
    const queryClient = newQueryClient();

    const { rerender } = renderHook(({ tmdbId }: { tmdbId: number | undefined }) => useWatchProviders('show', tmdbId), {
      wrapper: createWrapper(queryClient),
      initialProps: { tmdbId: undefined as number | undefined },
    });

    expect(catalogApiMocks.getWatchProviders).not.toHaveBeenCalled();

    rerender({ tmdbId: 1399 });

    await waitFor(() => expect(catalogApiMocks.getWatchProviders).toHaveBeenCalledWith('show', 1399, undefined));
  });
});

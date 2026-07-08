/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/features/library/hooks/use-library.ts (useLibrary)
 *
 * Mocking strategy: mock the `tracking.api` module (`getLibrary`) directly
 * via `vi.mock` + `vi.hoisted`, one level below the hook under test. This
 * keeps the hook spec independent from the network layer (already covered
 * by tests/lib/api/tracking.api.spec.ts) and focused on TanStack Query
 * wiring (queryKey shape, queryFn invocation, exposed states).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type LibraryQuery, type LibraryResponse } from '@bingelog/shared';

const trackingApiMocks = vi.hoisted(() => ({
  getLibrary: vi.fn<(query: Partial<LibraryQuery>) => Promise<LibraryResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useLibrary resolves the mocked getLibrary.
import { useLibrary } from '../../../src/features/library/hooks/use-library.js';

const emptyResponse: LibraryResponse = {
  page: 1,
  pageSize: 20,
  totalItems: 0,
  totalPages: 0,
  items: [],
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('useLibrary', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call getLibrary with an empty object when called without status or page', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(emptyResponse);

    const { result } = renderHook(() => useLibrary({}), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(trackingApiMocks.getLibrary).toHaveBeenCalledWith({});
  });

  it('should call getLibrary with the given status and page', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(emptyResponse);

    const { result } = renderHook(() => useLibrary({ status: TrackStatus.WATCHING, page: 2 }), {
      wrapper: createWrapper(newQueryClient()),
    });

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(trackingApiMocks.getLibrary).toHaveBeenCalledWith({ status: TrackStatus.WATCHING, page: 2 });
  });

  it('should expose isPending while the query is in flight', () => {
    trackingApiMocks.getLibrary.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useLibrary({}), { wrapper: createWrapper(newQueryClient()) });

    expect(result.current.isPending).toBe(true);
  });

  it('should expose the resolved data once the query succeeds', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(emptyResponse);

    const { result } = renderHook(() => useLibrary({}), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.data).toEqual(emptyResponse));
  });

  it('should expose isError when the query rejects', async () => {
    trackingApiMocks.getLibrary.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useLibrary({}), { wrapper: createWrapper(newQueryClient()) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('should use a stable query key that includes the status and page params', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(emptyResponse);
    const queryClient = newQueryClient();

    renderHook(() => useLibrary({ status: TrackStatus.COMPLETED, page: 3 }), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      const query = queryClient
        .getQueryCache()
        .find({ queryKey: ['library', { status: TrackStatus.COMPLETED, page: 3 }] });
      expect(query).toBeDefined();
    });
  });

  it('should refetch under a different query key when the status param changes', async () => {
    trackingApiMocks.getLibrary.mockResolvedValue(emptyResponse);
    const queryClient = newQueryClient();

    renderHook(() => useLibrary({ status: TrackStatus.PLANNED, page: 1 }), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(trackingApiMocks.getLibrary).toHaveBeenCalledWith({ status: TrackStatus.PLANNED, page: 1 }));

    renderHook(() => useLibrary({ status: TrackStatus.DROPPED, page: 1 }), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(trackingApiMocks.getLibrary).toHaveBeenCalledWith({ status: TrackStatus.DROPPED, page: 1 }));
    expect(
      queryClient.getQueryCache().find({ queryKey: ['library', { status: TrackStatus.PLANNED, page: 1 }] }),
    ).toBeDefined();
    expect(
      queryClient.getQueryCache().find({ queryKey: ['library', { status: TrackStatus.DROPPED, page: 1 }] }),
    ).toBeDefined();
  });
});

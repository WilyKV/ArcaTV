/**
 * RED phase — T4b (Module C, front, fiches média + ajout au suivi).
 *
 * Production code under test does not exist yet:
 *   - src/features/media/hooks/use-add-tracked-item.ts (useAddTrackedItem)
 *
 * Mocking strategy: mock the `tracking.api` module (`addTrackedItem`)
 * directly via `vi.mock` + `vi.hoisted`, and spy on the QueryClient
 * instance's `invalidateQueries` to verify the `['library']` cache is
 * invalidated after a successful mutation — without needing a real library
 * query registered anywhere. Mirrors the `renderHook` + `QueryClientProvider`
 * pattern of use-show.spec.tsx / use-search.spec.tsx, applied to a mutation
 * instead of a query.
 *
 * Note on the input's `status` field (see also tests/lib/api/tracking.api.spec.ts):
 * `z.infer<typeof addTrackedItemSchema>` (the shared `AddTrackedItem` type)
 * makes `status` a *required* TS key even though the schema uses
 * `.optional().default('PLANNED')` — Zod's `ZodDefault` output type is never
 * `undefined`. The "Add to my library" button only ever supplies
 * `{ tmdbId, mediaType }` (no status choice offered to the user), so
 * `useAddTrackedItem`'s mutation input is expected to accept that narrower,
 * status-optional shape and let the server apply its own `PLANNED` default —
 * these tests exercise exactly that 2-key call, without annotating it as the
 * exact `AddTrackedItem` type.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type TrackedItemResponse } from '@bingelog/shared';

interface AddTrackedItemMutationInput {
  readonly tmdbId: number;
  readonly mediaType: 'show' | 'movie';
}

const trackingApiMocks = vi.hoisted(() => ({
  addTrackedItem: vi.fn<(input: AddTrackedItemMutationInput) => Promise<TrackedItemResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => trackingApiMocks);

// Imported after the mock above so useAddTrackedItem resolves the mocked addTrackedItem.
import { useAddTrackedItem } from '../../../src/features/media/hooks/use-add-tracked-item.js';

const sampleResponse: TrackedItemResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  mediaType: 'show',
  tmdbId: 1399,
  status: TrackStatus.PLANNED,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { mutations: { retry: false } } });
}

describe('useAddTrackedItem', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should call addTrackedItem with the given input when mutate is invoked', async () => {
    trackingApiMocks.addTrackedItem.mockResolvedValue(sampleResponse);
    const { result } = renderHook(() => useAddTrackedItem(), { wrapper: createWrapper(newQueryClient()) });

    result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

    await waitFor(() =>
      expect(trackingApiMocks.addTrackedItem).toHaveBeenCalledWith({ tmdbId: 1399, mediaType: 'show' }),
    );
  });

  it('should invalidate the ["library"] query cache on success', async () => {
    trackingApiMocks.addTrackedItem.mockResolvedValue(sampleResponse);
    const queryClient = newQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useAddTrackedItem(), { wrapper: createWrapper(queryClient) });
    result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['library'] }));
  });

  it('should not invalidate the library cache when the mutation fails', async () => {
    trackingApiMocks.addTrackedItem.mockRejectedValue(new Error('boom'));
    const queryClient = newQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useAddTrackedItem(), { wrapper: createWrapper(queryClient) });
    result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('should expose isPending while the mutation is in flight', async () => {
    let resolveAdd!: (value: TrackedItemResponse) => void;
    trackingApiMocks.addTrackedItem.mockReturnValue(
      new Promise<TrackedItemResponse>((resolve) => {
        resolveAdd = resolve;
      }),
    );
    const { result } = renderHook(() => useAddTrackedItem(), { wrapper: createWrapper(newQueryClient()) });

    act(() => {
      result.current.mutate({ tmdbId: 1399, mediaType: 'show' });
    });

    // Asserted asynchronously: TanStack Query's mutation observer notifies
    // isPending on a deferred microtask/tick, never synchronously with
    // mutate() — the mutationFn promise is still unresolved at this point.
    await waitFor(() => expect(result.current.isPending).toBe(true));

    act(() => {
      resolveAdd(sampleResponse);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('should expose isSuccess and the resolved data once the mutation succeeds', async () => {
    trackingApiMocks.addTrackedItem.mockResolvedValue(sampleResponse);
    const { result } = renderHook(() => useAddTrackedItem(), { wrapper: createWrapper(newQueryClient()) });

    result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(sampleResponse);
  });

  it('should expose isError when the mutation rejects', async () => {
    trackingApiMocks.addTrackedItem.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useAddTrackedItem(), { wrapper: createWrapper(newQueryClient()) });

    result.current.mutate({ tmdbId: 1399, mediaType: 'show' });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

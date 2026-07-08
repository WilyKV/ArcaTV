/**
 * RED phase — T6b (Module C, front, NOTES ⭐ — couche hooks), targets
 * show/movie only (season/episode out of scope for this tranche).
 *
 * Production code under test does not exist yet:
 *   - src/features/ratings/hooks/use-rating.ts
 *     (useRatingByTarget, useUpsertRating, useDeleteRating)
 *
 * Mocking strategy: mock the `ratings.api` module (`getRatingByTarget`,
 * `upsertRating`, `deleteRating`) directly via `vi.mock` + `vi.hoisted`, one
 * level below the hooks under test — mirrors
 * tests/features/favorites/use-favorites.spec.tsx.
 *
 * Design imposed by these tests (documented for the developer):
 *   - useRatingByTarget(target) is a useQuery wrapper, queryKey
 *     ['ratings', 'by-target', target.targetType, target.tmdbId]. Its
 *     queryFn calls getRatingByTarget(target) and catches an ApiError whose
 *     status is 404 (or whose code is 'RATING_NOT_FOUND') to resolve `null`
 *     as a SUCCESS state (isError: false) — this is the "not rated yet"
 *     state, not a failure. Any OTHER error (e.g. a 503) must propagate and
 *     surface as a real query error (isError: true).
 *   - useUpsertRating() is a useMutation wrapper over upsertRating that
 *     invalidates ['ratings', 'by-target', input.targetType, input.tmdbId]
 *     onSuccess.
 *   - useDeleteRating(target) is a useMutation wrapper whose mutationFn takes
 *     a ratingId and calls deleteRating(ratingId), invalidating
 *     ['ratings', 'by-target', target.targetType, target.tmdbId] onSuccess.
 *
 * Lesson carried over from T6a: mutation/query state is NEVER read
 * synchronously right after calling `mutate()` / mounting the hook — every
 * assertion on async state goes through `waitFor`. The in-flight `isPending`
 * checks use a never-resolving promise (query) — no `act()` needed there
 * since nothing ever settles during the synchronous assertion.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProblemDetails, type RatingResponse } from '@bingelog/shared';

import { ApiError } from '../../../src/lib/api/errors.js';

interface RatingTarget {
  readonly targetType: 'show' | 'movie';
  readonly tmdbId: number;
}

interface UpsertRatingInput extends RatingTarget {
  readonly score: number;
  readonly comment?: string;
}

const ratingsApiMocks = vi.hoisted(() => ({
  getRatingByTarget: vi.fn<(target: RatingTarget) => Promise<RatingResponse>>(),
  upsertRating: vi.fn<(input: UpsertRatingInput) => Promise<RatingResponse>>(),
  deleteRating: vi.fn<(ratingId: string) => Promise<void>>(),
}));

vi.mock('../../../src/lib/api/endpoints/ratings.api.js', () => ratingsApiMocks);

// Imported after the mock above so the hooks resolve the mocked ratings.api.
import {
  useDeleteRating,
  useRatingByTarget,
  useUpsertRating,
} from '../../../src/features/ratings/hooks/use-rating.js';

const showTarget: RatingTarget = { targetType: 'show', tmdbId: 1399 };
const movieTarget: RatingTarget = { targetType: 'movie', tmdbId: 603 };

const showRating: RatingResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  target: { targetType: 'show', tmdbId: 1399 },
  score: 8,
  comment: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function notFoundError(): ApiError {
  return new ApiError(createProblemDetails({ title: 'Not Found', status: 404, code: 'RATING_NOT_FOUND' }));
}

function serviceUnavailableError(): ApiError {
  return new ApiError(createProblemDetails({ title: 'Service Unavailable', status: 503 }));
}

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

describe('use-rating', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('useRatingByTarget', () => {
    it('should call getRatingByTarget with the given target and expose the resolved rating as data', async () => {
      ratingsApiMocks.getRatingByTarget.mockResolvedValue(showRating);

      const { result } = renderHook(() => useRatingByTarget(showTarget), {
        wrapper: createWrapper(newQueryClient()),
      });

      await waitFor(() => expect(result.current.data).toEqual(showRating));
      expect(ratingsApiMocks.getRatingByTarget).toHaveBeenCalledWith(showTarget);
    });

    it('should use the ["ratings","by-target",targetType,tmdbId] query key', async () => {
      ratingsApiMocks.getRatingByTarget.mockResolvedValue(showRating);
      const queryClient = newQueryClient();

      renderHook(() => useRatingByTarget(showTarget), { wrapper: createWrapper(queryClient) });

      await waitFor(() => {
        expect(queryClient.getQueryCache().find({ queryKey: ['ratings', 'by-target', 'show', 1399] })).toBeDefined();
      });
    });

    it('should resolve to data: null (success, not an error) when the target has never been rated (404 RATING_NOT_FOUND)', async () => {
      ratingsApiMocks.getRatingByTarget.mockRejectedValue(notFoundError());

      const { result } = renderHook(() => useRatingByTarget(movieTarget), {
        wrapper: createWrapper(newQueryClient()),
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toBeNull();
      expect(result.current.isError).toBe(false);
    });

    it('should propagate a non-404 ApiError as a real query error', async () => {
      ratingsApiMocks.getRatingByTarget.mockRejectedValue(serviceUnavailableError());

      const { result } = renderHook(() => useRatingByTarget(showTarget), {
        wrapper: createWrapper(newQueryClient()),
      });

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(result.current.error).toBeInstanceOf(ApiError);
      expect((result.current.error as ApiError).status).toBe(503);
    });

    it('should expose isPending while the underlying call is in flight', () => {
      ratingsApiMocks.getRatingByTarget.mockReturnValue(new Promise(() => {}));

      const { result } = renderHook(() => useRatingByTarget(showTarget), {
        wrapper: createWrapper(newQueryClient()),
      });

      expect(result.current.isPending).toBe(true);
    });
  });

  describe('useUpsertRating', () => {
    it('should call upsertRating with the given input when mutate is invoked', async () => {
      ratingsApiMocks.upsertRating.mockResolvedValue(showRating);
      const { result } = renderHook(() => useUpsertRating(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ targetType: 'show', tmdbId: 1399, score: 8 });

      await waitFor(() =>
        expect(ratingsApiMocks.upsertRating).toHaveBeenCalledWith({ targetType: 'show', tmdbId: 1399, score: 8 }),
      );
    });

    it('should invalidate the ["ratings","by-target",targetType,tmdbId] query cache on success', async () => {
      ratingsApiMocks.upsertRating.mockResolvedValue(showRating);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useUpsertRating(), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ targetType: 'show', tmdbId: 1399, score: 8 });

      await waitFor(() =>
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['ratings', 'by-target', 'show', 1399] }),
      );
    });

    it('should invalidate the query cache for the MOVIE target when upserting a movie rating', async () => {
      ratingsApiMocks.upsertRating.mockResolvedValue(showRating);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useUpsertRating(), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ targetType: 'movie', tmdbId: 603, score: 6 });

      await waitFor(() =>
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['ratings', 'by-target', 'movie', 603] }),
      );
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      ratingsApiMocks.upsertRating.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useUpsertRating(), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ targetType: 'show', tmdbId: 1399, score: 8 });

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('should expose isSuccess and the resolved data once the mutation succeeds', async () => {
      ratingsApiMocks.upsertRating.mockResolvedValue(showRating);
      const { result } = renderHook(() => useUpsertRating(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ targetType: 'show', tmdbId: 1399, score: 8 });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toEqual(showRating);
    });

    it('should expose isError when the mutation rejects', async () => {
      ratingsApiMocks.upsertRating.mockRejectedValue(new Error('boom'));
      const { result } = renderHook(() => useUpsertRating(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ targetType: 'show', tmdbId: 1399, score: 8 });

      await waitFor(() => expect(result.current.isError).toBe(true));
    });
  });

  describe('useDeleteRating', () => {
    const RATING_ID = '11111111-1111-4111-8111-111111111111';

    it('should call deleteRating with the given ratingId when mutate is invoked', async () => {
      ratingsApiMocks.deleteRating.mockResolvedValue(undefined);
      const { result } = renderHook(() => useDeleteRating(showTarget), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(RATING_ID);

      await waitFor(() => expect(ratingsApiMocks.deleteRating).toHaveBeenCalledWith(RATING_ID));
    });

    it('should invalidate the ["ratings","by-target",targetType,tmdbId] query cache on success', async () => {
      ratingsApiMocks.deleteRating.mockResolvedValue(undefined);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useDeleteRating(movieTarget), { wrapper: createWrapper(queryClient) });
      result.current.mutate(RATING_ID);

      await waitFor(() =>
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['ratings', 'by-target', 'movie', 603] }),
      );
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      ratingsApiMocks.deleteRating.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useDeleteRating(showTarget), { wrapper: createWrapper(queryClient) });
      result.current.mutate(RATING_ID);

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('should expose isSuccess once the mutation succeeds', async () => {
      ratingsApiMocks.deleteRating.mockResolvedValue(undefined);
      const { result } = renderHook(() => useDeleteRating(showTarget), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(RATING_ID);

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });

    it('should expose isError when the mutation rejects', async () => {
      ratingsApiMocks.deleteRating.mockRejectedValue(new Error('boom'));
      const { result } = renderHook(() => useDeleteRating(showTarget), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(RATING_ID);

      await waitFor(() => expect(result.current.isError).toBe(true));
    });
  });
});

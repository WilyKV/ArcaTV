import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';

import type { RatingResponse } from '@arcatv/shared';

import { ApiError } from '../../../lib/api/errors.js';
import {
  deleteRating,
  getRatingByTarget,
  upsertRating,
  type RatingTargetInput,
  type UpsertRatingInput,
} from '../../../lib/api/endpoints/ratings.storage.js';

function isNotRatedError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.code === 'RATING_NOT_FOUND');
}

async function fetchRatingOrNull(target: RatingTargetInput): Promise<RatingResponse | null> {
  try {
    return await getRatingByTarget(target);
  } catch (error) {
    if (isNotRatedError(error)) return null;
    throw error;
  }
}

/**
 * `data` resolves to the caller's rating for `target`, or `null` when the
 * target has never been rated (a 404 RATING_NOT_FOUND is a SUCCESS state
 * here, not a query error — see ratings.api.ts's `getRatingByTarget` doc).
 */
export function useRatingByTarget(
  target: RatingTargetInput,
): UseQueryResult<RatingResponse | null> {
  return useQuery({
    queryKey: ['ratings', 'by-target', target.targetType, target.tmdbId],
    queryFn: () => fetchRatingOrNull(target),
  });
}

export function useUpsertRating(): UseMutationResult<RatingResponse, Error, UpsertRatingInput> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpsertRatingInput) => upsertRating(input),
    onSuccess: (_data, input) => {
      void queryClient.invalidateQueries({
        queryKey: ['ratings', 'by-target', input.targetType, input.tmdbId],
      });
      // Refresh the gamification rating count so the badge/XP update.
      void queryClient.invalidateQueries({ queryKey: ['gamification', 'ratings-count'] });
    },
  });
}

export function useDeleteRating(target: RatingTargetInput): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (ratingId: string) => deleteRating(ratingId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['ratings', 'by-target', target.targetType, target.tmdbId],
      });
    },
  });
}

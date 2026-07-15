import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';

import type { CommentResponse } from '@arcatv/shared';

import { ApiError } from '../../../lib/api/errors.js';
import {
  deleteComment,
  getCommentByTarget,
  upsertComment,
  type CommentTargetInput,
  type UpsertCommentInput,
} from '../../../lib/api/endpoints/comments.api.js';

function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.code === 'COMMENT_NOT_FOUND');
}

async function fetchCommentOrNull(target: CommentTargetInput): Promise<CommentResponse | null> {
  try {
    return await getCommentByTarget(target);
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

/**
 * `data` resolves to the caller's comment for `target`, or `null` when none
 * exists yet (a 404 COMMENT_NOT_FOUND is a SUCCESS state here). Only enabled
 * for cloud accounts — pass `{ enabled: cloudEnabled }`.
 */
export function useCommentByTarget(
  target: CommentTargetInput,
  options?: { enabled?: boolean },
): UseQueryResult<CommentResponse | null> {
  return useQuery({
    queryKey: ['comments', 'by-target', target.mediaType, target.tmdbId],
    queryFn: () => fetchCommentOrNull(target),
    enabled: options?.enabled ?? true,
  });
}

export function useUpsertComment(): UseMutationResult<CommentResponse, Error, UpsertCommentInput> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpsertCommentInput) => upsertComment(input),
    onSuccess: (_data, input) => {
      void queryClient.invalidateQueries({
        queryKey: ['comments', 'by-target', input.mediaType, input.tmdbId],
      });
      // Refresh the gamification comment count so the badge/XP update.
      void queryClient.invalidateQueries({ queryKey: ['gamification', 'comments-count'] });
    },
  });
}

export function useDeleteComment(target: CommentTargetInput): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (commentId: string) => deleteComment(commentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['comments', 'by-target', target.mediaType, target.tmdbId],
      });
    },
  });
}

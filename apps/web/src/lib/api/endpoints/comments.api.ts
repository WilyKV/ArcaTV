import { commentCountResponseSchema, commentResponseSchema, type CommentMediaType, type CommentResponse } from '@arcatv/shared';

import { storageModeStore } from '../../storage/storage-mode.js';
import { apiRequest, apiRequestParsed } from '../client.js';

/**
 * Comments are a CLOUD-ONLY feature: unlike ratings/favorites/tracking there is
 * no local-first `.storage.ts` facade — a comment always talks to the server,
 * and the UI only renders the section for a `cloudEnabled` account. The API is
 * additionally gated by `CloudGuard` server-side (403 for a non-cloud caller).
 */
export interface CommentTargetInput {
  readonly mediaType: CommentMediaType;
  readonly tmdbId: number;
}

export interface UpsertCommentInput extends CommentTargetInput {
  readonly body: string;
}

/**
 * GET /comments/by-target. Does NOT swallow a 404 COMMENT_NOT_FOUND — the
 * server returns it when the caller has never commented the target; turning
 * that into a `null` success state is the consuming hook's job.
 */
export async function getCommentByTarget(target: CommentTargetInput): Promise<CommentResponse> {
  return apiRequestParsed(commentResponseSchema, '/comments/by-target', {
    auth: true,
    query: { mediaType: target.mediaType, tmdbId: target.tmdbId },
  });
}

export async function upsertComment(input: UpsertCommentInput): Promise<CommentResponse> {
  return apiRequestParsed(commentResponseSchema, '/comments', {
    auth: true,
    method: 'POST',
    body: { mediaType: input.mediaType, tmdbId: input.tmdbId, body: input.body },
  });
}

export async function deleteComment(commentId: string): Promise<void> {
  await apiRequest(`/comments/${commentId}`, { auth: true, method: 'DELETE' });
}

/**
 * How many comments the caller has written — feeds gamification XP/badges.
 * Comments are cloud-only, so local-first accounts always have 0 (no network
 * call); cloud accounts fetch the server count.
 */
export async function getCommentsCount(): Promise<number> {
  if (storageModeStore.get().mode !== 'cloud') {
    return 0;
  }
  const { count } = await apiRequestParsed(commentCountResponseSchema, '/comments/count', { auth: true });
  return count;
}

import { z } from 'zod';

/**
 * Stable, machine-readable error codes for the `comments` module (a cloud
 * user's single free-text note on a show/movie), surfaced as the `code` field
 * of the RFC 7807 problem+json body. Mirrors `RatingErrorCode`'s shape.
 *
 * Anti-enumeration note (OWASP A01, ADR-0009): `COMMENT_NOT_FOUND` is returned
 * with HTTP 404 whether the comment truly does not exist OR belongs to another
 * user — there is deliberately no distinct 403.
 */
export const CommentErrorCode = {
  /**
   * No `Comment` matches the given id/target for the authenticated user —
   * never created, deleted, or owned by another user (anti-enumeration).
   * Also used by `GET /comments/by-target` when the caller has none yet.
   * Always HTTP 404, never 403.
   */
  COMMENT_NOT_FOUND: 'COMMENT_NOT_FOUND',
} as const;

export type CommentErrorCode = (typeof CommentErrorCode)[keyof typeof CommentErrorCode];

export const commentErrorCodeSchema = z.nativeEnum(CommentErrorCode);

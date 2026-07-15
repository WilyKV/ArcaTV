import { z } from 'zod';

import { tmdbIdSchema } from './catalog.contract.js';

/**
 * Contracts for the `comments` module: a single free-text note a *cloud*
 * (subscription) user attaches to one show or movie. Unlike `ratings` (a 1-10
 * score on four polymorphic targets), a comment is deliberately narrow:
 *
 *  - Target is exactly one of a SHOW or a MOVIE, addressed by its own `tmdbId`
 *    (`commentMediaTypeSchema` — lower-case `show`/`movie`, matching the
 *    fiche-level convention used by tracking/ratings, NOT the internal
 *    upper-case media-type enum). Seasons/episodes are out of scope.
 *  - One comment per (user, mediaType, tmdbId) — enforced in the DB by
 *    `@@unique([userId, mediaType, tmdbId])` (apps/api/prisma/schema.prisma).
 *    `POST /comments` is therefore an UPSERT: re-submitting for the same
 *    (user, target) updates the existing comment in place, never a 409 and
 *    never a second row (ADR-0010).
 *  - Strict user isolation (ADR-0009): NONE of these schemas carry a `userId`
 *    — the authenticated id always comes from `@CurrentUser()`, never the
 *    body/query/path. A `userId` field here would be an IDOR vector.
 *  - Cloud-only feature: the endpoints are additionally gated server-side by a
 *    cloud-entitlement guard (see apps/api/src/comments/interface/cloud.guard.ts)
 *    so a non-subscription account cannot reach them even with a valid JWT.
 *  - `.strict()` everywhere: an unexpected extra field (a stray `userId`/`id`)
 *    is rejected 400 rather than silently ignored.
 */

// ---------------------------------------------------------------------------
// Wire-level media-type discriminator. Lower-case (`show`/`movie`), matching
// tracking/ratings' fiche convention — NOT the internal upper-case enum.
// ---------------------------------------------------------------------------

export const commentMediaTypeSchema = z.enum(['show', 'movie']);

export type CommentMediaType = z.infer<typeof commentMediaTypeSchema>;

// ---------------------------------------------------------------------------
// Body bounds.
// ---------------------------------------------------------------------------

export const MAX_COMMENT_BODY_LENGTH = 4000;

export const commentBodySchema = z.string().trim().min(1).max(MAX_COMMENT_BODY_LENGTH);

// ---------------------------------------------------------------------------
// POST /api/v1/comments — UPSERT the caller's comment for one show/movie.
// 201 (created) or 200 (updated in place), decided by the controller from the
// use-case's `created: boolean` — never a wire-level field on the schema.
// ---------------------------------------------------------------------------

export const upsertCommentSchema = z
  .object({
    mediaType: commentMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    body: commentBodySchema,
  })
  .strict();

export type UpsertComment = z.infer<typeof upsertCommentSchema>;

export const commentResponseSchema = z
  .object({
    id: z.string().uuid(),
    mediaType: commentMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    body: commentBodySchema,
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type CommentResponse = z.infer<typeof commentResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/comments/by-target?mediaType&tmdbId — the caller's comment for
// one specific target (200 with the comment, or 404 COMMENT_NOT_FOUND — never
// a bare `null` 200 body, anti-enumeration, same convention as ratings). Query
// values arrive as strings, so `tmdbId` is coerced.
// ---------------------------------------------------------------------------

export const commentByTargetQuerySchema = z
  .object({
    mediaType: commentMediaTypeSchema,
    tmdbId: z.coerce.number().int().positive(),
  })
  .strict();

export type CommentByTargetQuery = z.infer<typeof commentByTargetQuerySchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/comments/count — how many comments the caller has written
// (feeds gamification XP/badges). Cloud-gated like the rest of the module.
// ---------------------------------------------------------------------------

export const commentCountResponseSchema = z
  .object({
    count: z.number().int().nonnegative(),
  })
  .strict();

export type CommentCountResponse = z.infer<typeof commentCountResponseSchema>;

// ---------------------------------------------------------------------------
// DELETE /api/v1/comments/:commentId
// ---------------------------------------------------------------------------

export const commentIdParamSchema = z
  .object({
    commentId: z.string().uuid(),
  })
  .strict();

export type CommentIdParam = z.infer<typeof commentIdParamSchema>;

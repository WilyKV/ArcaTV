import { z } from 'zod';

import { tmdbIdSchema } from './catalog.contract.js';

/**
 * Contracts for the `ratings` module: a user's personal 1-10 score (+ an
 * optional comment) on exactly one of four polymorphic, mutually-exclusive
 * targets — a show, a season, an episode, or a movie. Kept in packages/shared
 * so apps/web and apps/api agree on exactly the same wire shapes for every
 * `/api/v1/ratings/*` endpoint.
 *
 * Decisions baked into these schemas (do not relax without revisiting the
 * ratings feature's design — see the RED-phase test suite under
 * apps/api/src/ratings/** and apps/api/test/ratings-*.e2e-spec.ts for the full
 * rationale of each):
 *
 *  - Strict user isolation: NONE of these schemas ever carry a `userId` field
 *    — the authenticated user's id always comes from `@CurrentUser()` (the
 *    JWT `sub` claim), never from the request body/query/path. A `userId`
 *    field on any of these would be a direct IDOR vector (ADR-0009).
 *  - Score scale: an INTEGER 1-10 (`ratingScoreSchema`). `comment` is
 *    optional, bounded to `MAX_RATING_COMMENT_LENGTH` characters.
 *  - Exactly one target per rating: `upsertRatingSchema` is a closed,
 *    `targetType`-discriminated union with exactly four branches (show/
 *    season/episode/movie). A show/movie target is identified by its own
 *    `tmdbId`; a season target by `(showTmdbId, seasonNumber)`; an episode
 *    target by `(showTmdbId, seasonNumber, episodeNumber)` — season/episode
 *    are addressed relative to their parent show's tmdbId, there is no
 *    standalone "season tmdbId" wire concept exposed here.
 *  - One `Rating` per (user, target) — enforced in the DB by
 *    `@@unique([userId, showId])` / `@@unique([userId, seasonId])` /
 *    `@@unique([userId, episodeId])` / `@@unique([userId, movieId])`
 *    (apps/api/prisma/schema.prisma). `upsertRatingSchema` is the sole entry
 *    point that can create or update one — POST /ratings is an UPSERT:
 *    re-submitting for the same (user, target) updates the existing rating in
 *    place (200), it is never a 409 and never creates a second row (see
 *    apps/api/src/ratings/application/use-cases/upsert-rating.use-case.spec.ts).
 *  - `.strict()` everywhere: an unexpected extra field (client typo, or a
 *    stray `userId`/`id` a caller tries to smuggle in) is rejected with 400
 *    rather than silently ignored — same convention as every other
 *    `.strict()` contract in this package.
 */

// ---------------------------------------------------------------------------
// Wire-level target-type discriminator for ratings' HTTP boundary.
// Deliberately lower-case (`show`/`season`/`episode`/`movie`), matching
// `trackedItemMediaTypeSchema`'s convention (tracking.contract.ts) — this is
// NOT the same enum as `@bingelog/shared`'s upper-case, internal
// `ratableMediaTypeSchema` (enums/media-type.enum.ts). The application layer
// maps one to the other explicitly; this schema never mixes them.
// ---------------------------------------------------------------------------

export const ratingTargetTypeSchema = z.enum(['show', 'season', 'episode', 'movie']);

export type RatingTargetType = z.infer<typeof ratingTargetTypeSchema>;

// ---------------------------------------------------------------------------
// Score / comment bounds.
// ---------------------------------------------------------------------------

export const MIN_RATING_SCORE = 1;
export const MAX_RATING_SCORE = 10;
export const MAX_RATING_COMMENT_LENGTH = 2000;

/** Integer 1-10 personal score. See prisma/schema.prisma's Rating.score column. */
export const ratingScoreSchema = z.number().int().min(MIN_RATING_SCORE).max(MAX_RATING_SCORE);

export const ratingCommentSchema = z.string().trim().min(1).max(MAX_RATING_COMMENT_LENGTH);

/** Season/episode numbers: non-negative integers (season 0 = "specials", same convention as tracking.contract.ts's markSeasonWatchedParamSchema). */
export const ratingSeasonNumberSchema = z.number().int().min(0);
export const ratingEpisodeNumberSchema = z.number().int().min(0);

// ---------------------------------------------------------------------------
// Target identity shapes, reused (without score/comment) both by
// upsertRatingSchema (POST body) and ratingTargetSchema (response echo).
// ---------------------------------------------------------------------------

export const showRatingTargetSchema = z
  .object({
    targetType: z.literal('show'),
    tmdbId: tmdbIdSchema,
  })
  .strict();

export const movieRatingTargetSchema = z
  .object({
    targetType: z.literal('movie'),
    tmdbId: tmdbIdSchema,
  })
  .strict();

export const seasonRatingTargetSchema = z
  .object({
    targetType: z.literal('season'),
    showTmdbId: tmdbIdSchema,
    seasonNumber: ratingSeasonNumberSchema,
  })
  .strict();

export const episodeRatingTargetSchema = z
  .object({
    targetType: z.literal('episode'),
    showTmdbId: tmdbIdSchema,
    seasonNumber: ratingSeasonNumberSchema,
    episodeNumber: ratingEpisodeNumberSchema,
  })
  .strict();

/**
 * Closed, `targetType`-discriminated union identifying WHICH of the four
 * exclusive targets a rating (or a rating request) refers to — without the
 * score/comment payload. Reused by `ratingResponseSchema.target` (response
 * echo) and composed into `upsertRatingSchema` below (request body, extended
 * with score/comment).
 */
export const ratingTargetSchema = z.discriminatedUnion('targetType', [
  showRatingTargetSchema,
  seasonRatingTargetSchema,
  episodeRatingTargetSchema,
  movieRatingTargetSchema,
]);

export type RatingTarget = z.infer<typeof ratingTargetSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/ratings — UPSERT a rating for exactly one of the four targets.
// 201 (created) or 200 (updated an existing rating for that (user, target)),
// decided by the controller from the use-case's `created: boolean` — never a
// wire-level field on this schema itself (mirrors
// tracking.contract.ts's addTrackedItemSchema/trackedItemResponseSchema,
// where `created` similarly never appears on the wire).
// ---------------------------------------------------------------------------

export const upsertRatingSchema = z.discriminatedUnion('targetType', [
  showRatingTargetSchema.extend({ score: ratingScoreSchema, comment: ratingCommentSchema.optional() }).strict(),
  seasonRatingTargetSchema.extend({ score: ratingScoreSchema, comment: ratingCommentSchema.optional() }).strict(),
  episodeRatingTargetSchema.extend({ score: ratingScoreSchema, comment: ratingCommentSchema.optional() }).strict(),
  movieRatingTargetSchema.extend({ score: ratingScoreSchema, comment: ratingCommentSchema.optional() }).strict(),
]);

export type UpsertRating = z.infer<typeof upsertRatingSchema>;

export const ratingResponseSchema = z
  .object({
    id: z.string().uuid(),
    target: ratingTargetSchema,
    score: ratingScoreSchema,
    comment: ratingCommentSchema.nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type RatingResponse = z.infer<typeof ratingResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/ratings/:ratingId
// DELETE /api/v1/ratings/:ratingId
// ---------------------------------------------------------------------------

export const ratingIdParamSchema = z
  .object({
    ratingId: z.string().uuid(),
  })
  .strict();

export type RatingIdParam = z.infer<typeof ratingIdParamSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/ratings/by-target — fetch the caller's rating for one specific
// target (200 if one exists, 404 RATING_NOT_FOUND otherwise — never a bare
// `null` 200 body, see get-rating-by-target.use-case.spec.ts's doc comment
// for the anti-enumeration rationale). Query-string values always arrive as
// strings, so every numeric field is coerced — same convention as
// catalog.contract.ts's tmdbIdPathParamSchema / tracking.contract.ts's
// markSeasonWatchedParamSchema.
// ---------------------------------------------------------------------------

const tmdbIdQuerySchema = z.coerce.number().int().positive();
const seasonNumberQuerySchema = z.coerce.number().int().min(0);
const episodeNumberQuerySchema = z.coerce.number().int().min(0);

export const ratingByTargetQuerySchema = z.discriminatedUnion('targetType', [
  z.object({ targetType: z.literal('show'), tmdbId: tmdbIdQuerySchema }).strict(),
  z.object({ targetType: z.literal('movie'), tmdbId: tmdbIdQuerySchema }).strict(),
  z
    .object({ targetType: z.literal('season'), showTmdbId: tmdbIdQuerySchema, seasonNumber: seasonNumberQuerySchema })
    .strict(),
  z
    .object({
      targetType: z.literal('episode'),
      showTmdbId: tmdbIdQuerySchema,
      seasonNumber: seasonNumberQuerySchema,
      episodeNumber: episodeNumberQuerySchema,
    })
    .strict(),
]);

export type RatingByTargetQuery = z.infer<typeof ratingByTargetQuerySchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/ratings — the caller's ratings, filtered (optional targetType)
// and paginated, sorted by updatedAt DESC (most recently rated/edited first
// — the Rating model has no separate "ratedAt" column, see prisma/schema.prisma;
// `updatedAt` IS the "last rated at" timestamp since a re-rate is an update
// in place, not a new row).
// ---------------------------------------------------------------------------

export const DEFAULT_RATINGS_PAGE = 1;
export const DEFAULT_RATINGS_PAGE_SIZE = 20;

/**
 * Upper bound on `pageSize` — same rationale as tracking.contract.ts's
 * `MAX_LIBRARY_PAGE_SIZE`: an unbounded page size lets a client force an
 * arbitrarily large single-query read it has no legitimate UI need for.
 */
export const MAX_RATINGS_PAGE_SIZE = 100;

export const listRatingsQuerySchema = z
  .object({
    targetType: ratingTargetTypeSchema.optional(),
    page: z.coerce.number().int().positive().default(DEFAULT_RATINGS_PAGE),
    pageSize: z.coerce.number().int().positive().max(MAX_RATINGS_PAGE_SIZE).default(DEFAULT_RATINGS_PAGE_SIZE),
  })
  .strict();

export type ListRatingsQuery = z.infer<typeof listRatingsQuerySchema>;

export const listRatingsResponseSchema = z
  .object({
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    totalItems: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    items: z.array(ratingResponseSchema),
  })
  .strict();

export type ListRatingsResponse = z.infer<typeof listRatingsResponseSchema>;

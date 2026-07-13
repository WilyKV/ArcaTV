import { z } from 'zod';

import { displayNameSchema } from './auth.contract.js';
import { tmdbIdSchema } from './catalog.contract.js';
import { trackedItemMediaTypeSchema } from './tracking.contract.js';

/**
 * Contracts for the `profile` module — the user's own rich profile page
 * (banner, display name, social counts). Kept in packages/shared so apps/web
 * and apps/api agree on exactly the same wire shapes for `/api/v1/profile/*`.
 *
 * Isolation (ADR-0009): none of these carry a `userId` for the caller — the
 * authenticated user always comes from `@CurrentUser()`. The only place a
 * user id appears on the wire is `userIdParamSchema`, the *target* of a
 * follow/unfollow action (never a data-access scope).
 */

/**
 * The profile banner: a reference (TMDB id + media type) to a show/movie the
 * user picked. The frontend resolves the actual image from that media; no
 * file is ever stored server-side.
 */
export const profileBannerSchema = z
  .object({
    tmdbId: tmdbIdSchema,
    mediaType: trackedItemMediaTypeSchema,
  })
  .strict();

export type ProfileBanner = z.infer<typeof profileBannerSchema>;

/**
 * GET /api/v1/profile/me — the caller's profile header + social counts.
 * `banner` is required-nullable (`null` = no banner chosen, an explicit
 * state, never an omission). Counts are non-negative integers:
 *  - followingCount = "abonnements" (users the caller follows)
 *  - followersCount = "abonnés" (users following the caller)
 *  - commentCount   = ratings the caller left a (non-empty) comment on
 */
export const profileResponseSchema = z
  .object({
    displayName: displayNameSchema,
    banner: profileBannerSchema.nullable(),
    followingCount: z.number().int().nonnegative(),
    followersCount: z.number().int().nonnegative(),
    commentCount: z.number().int().nonnegative(),
  })
  .strict();

export type ProfileResponse = z.infer<typeof profileResponseSchema>;

/**
 * PATCH /api/v1/profile/me — partial update of the caller's profile. Every
 * field is optional (tri-state for `banner`): key absent = leave unchanged,
 * `banner: null` = clear the banner, `banner: {...}` = set it.
 */
export const updateProfileSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    banner: profileBannerSchema.nullable().optional(),
  })
  .strict();

export type UpdateProfile = z.infer<typeof updateProfileSchema>;

/**
 * Path param for POST/DELETE /api/v1/profile/follows/:userId — the *target*
 * user to follow/unfollow (the follower is always `@CurrentUser()`).
 */
export const userIdParamSchema = z
  .object({
    userId: z.string().uuid(),
  })
  .strict();

export type UserIdParam = z.infer<typeof userIdParamSchema>;

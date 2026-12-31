import { z } from 'zod';

import { assistantTokenInfoSchema } from './assistant-token.contract.js';
import { emailSchema, displayNameSchema } from './auth.contract.js';
import { tmdbIdSchema } from './catalog.contract.js';
import { favoriteMediaTypeSchema } from './favorites.contract.js';
import { listCoverImageSchema, listItemFrenchTitleSchema, listItemMediaTypeSchema, listSeasonNumberSchema } from './lists.contract.js';
import { sharedMarathonSchema } from './marathon-share.contract.js';
import { ratingScoreSchema, ratingTargetSchema } from './ratings.contract.js';
import { trackedItemMediaTypeSchema } from './tracking.contract.js';
import { trackStatusSchema } from '../enums/track-status.enum.js';

/**
 * Contract for `GET /api/v1/auth/me/export` (Module D / RGPD — right to data
 * portability). A JSON snapshot of the authenticated caller's library, profile,
 * published comments, outgoing follows and import summaries.
 *
 * Decisions mirrored from every sibling contract in this package:
 *  - Strict user isolation: no `userId` anywhere — the caller's identity
 *    comes solely from `account` (their own row), never a field a client
 *    could smuggle in (this is a response-only schema, there is no request
 *    body to smuggle anything into in the first place).
 *  - `.strict()` at every object level, so an accidental extra/leaked field
 *    (e.g. `passwordHash`, an internal resource id) fails validation instead
 *    of silently shipping to the client.
 *  - `comment` on a rating export entry is nullable but ALWAYS present
 *    (never optional) — same convention as `ratingResponseSchema.comment`
 *    (ratings.contract.ts).
 */

export const accountExportAccountSchema = z
  .object({
    id: z.string().uuid(),
    email: emailSchema,
    displayName: displayNameSchema,
    createdAt: z.string().datetime(),
    banner: z.object({ mediaType: trackedItemMediaTypeSchema, tmdbId: tmdbIdSchema }).strict().nullable().optional(),
  })
  .strict();

export type AccountExportAccount = z.infer<typeof accountExportAccountSchema>;

export const accountExportTrackedItemSchema = z
  .object({
    mediaType: trackedItemMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    status: trackStatusSchema,
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type AccountExportTrackedItem = z.infer<typeof accountExportTrackedItemSchema>;

export const accountExportWatchedEpisodeSchema = z
  .object({
    showTmdbId: tmdbIdSchema,
    seasonNumber: z.number().int().min(0),
    episodeNumber: z.number().int().min(0),
    watchedAt: z.string().datetime(),
  })
  .strict();

export type AccountExportWatchedEpisode = z.infer<typeof accountExportWatchedEpisodeSchema>;

export const accountExportRatingSchema = z
  .object({
    target: ratingTargetSchema,
    score: ratingScoreSchema,
    comment: z.string().nullable(),
    createdAt: z.string().datetime(),
  })
  .strict();

export type AccountExportRating = z.infer<typeof accountExportRatingSchema>;

export const accountExportFavoriteSchema = z
  .object({
    mediaType: favoriteMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    createdAt: z.string().datetime(),
  })
  .strict();

export type AccountExportFavorite = z.infer<typeof accountExportFavoriteSchema>;

export const accountExportListItemSchema = z
  .object({
    mediaType: listItemMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    frenchTitle: listItemFrenchTitleSchema.optional(),
    seasonNumber: listSeasonNumberSchema.optional(),
    position: z.number().int().nonnegative(),
  })
  .strict();

export type AccountExportListItem = z.infer<typeof accountExportListItemSchema>;

export const accountExportListSchema = z
  .object({
    name: z.string().min(1),
    description: z.string().nullable(),
    coverImage: listCoverImageSchema.optional(),
    createdAt: z.string().datetime(),
    items: z.array(accountExportListItemSchema),
  })
  .strict();

export type AccountExportList = z.infer<typeof accountExportListSchema>;

export const accountExportSchema = z
  .object({
    exportedAt: z.string().datetime(),
    account: accountExportAccountSchema,
    trackedItems: z.array(accountExportTrackedItemSchema),
    watchedEpisodes: z.array(accountExportWatchedEpisodeSchema),
    ratings: z.array(accountExportRatingSchema),
    favorites: z.array(accountExportFavoriteSchema),
    lists: z.array(accountExportListSchema),
    sharedMarathons: z.array(sharedMarathonSchema).optional(),
    assistantTokens: z.array(assistantTokenInfoSchema.omit({ id: true })).optional(),
    assistantConnections: z.array(assistantTokenInfoSchema.omit({ id: true })).optional(),
    comments: z.array(z.object({
      mediaType: trackedItemMediaTypeSchema,
      tmdbId: tmdbIdSchema,
      body: z.string(),
      createdAt: z.string().datetime(),
      updatedAt: z.string().datetime(),
    }).strict()).optional(),
    outgoingFollows: z.array(z.object({
      displayName: displayNameSchema,
      createdAt: z.string().datetime(),
    }).strict()).optional(),
    imports: z.array(z.object({
      sourceFormat: z.string().nullable(),
      status: z.string(),
      createdAt: z.string().datetime(),
      completedAt: z.string().datetime().nullable(),
    }).strict()).optional(),
  })
  .strict();

export type AccountExport = z.infer<typeof accountExportSchema>;

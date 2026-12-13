import { z } from 'zod';

import { tmdbIdSchema } from './catalog.contract.js';

/**
 * Contracts for the `favorites` module: a simple, UNORDERED per-user set of
 * favorited shows/movies (contrast with `lists.contract.ts`'s named, ordered
 * collections). Kept in packages/shared so apps/web and apps/api agree on
 * exactly the same wire shapes for every `/api/v1/favorites/*` endpoint.
 *
 * Decisions baked into these schemas (do not relax without revisiting the
 * favorites feature's design — see the RED-phase test suite under
 * apps/api/src/favorites/** and apps/api/test/favorites-*.e2e-spec.ts for the
 * full rationale of each):
 *
 *  - Strict user isolation: NONE of these schemas ever carry a `userId`
 *    field — the authenticated user's id always comes from `@CurrentUser()`
 *    (the JWT `sub` claim), never from the request body/query/path. A
 *    `userId` field on any of these would be a direct IDOR vector.
 *  - One `Favorite` per (user, show) or (user, movie) — enforced in the DB
 *    by `@@unique([userId, showId])` / `@@unique([userId, movieId])`
 *    (apps/api/prisma/schema.prisma). `addFavoriteSchema` is the sole entry
 *    point that can create one; re-submitting the same tmdbId/mediaType is
 *    idempotent (ADR-0010: UNIQUE + catch P2002, never a 409).
 *  - `isPublic`/public sharing is explicitly OUT OF SCOPE (deferred to v2):
 *    there is no `isPublic` field anywhere in this contract, and no public
 *    read route exists for favorites at all.
 *  - `.strict()` everywhere: an unexpected extra field (client typo, or a
 *    stray `userId`/`id` a caller tries to smuggle in) is rejected with 400
 *    rather than silently ignored — same convention as tracking.contract.ts.
 */

// ---------------------------------------------------------------------------
// Wire-level media type discriminator for favorites' HTTP boundary.
// Deliberately lower-case (`show`/`movie`) — see trackedItemMediaTypeSchema's
// doc comment (tracking.contract.ts) for why this is declared locally rather
// than imported cross-module.
// ---------------------------------------------------------------------------

export const favoriteMediaTypeSchema = z.enum(['show', 'movie']);

export type FavoriteMediaType = z.infer<typeof favoriteMediaTypeSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/favorites — add a show/movie to the user's favorites.
// ---------------------------------------------------------------------------

export const addFavoriteSchema = z
  .object({
    tmdbId: tmdbIdSchema,
    mediaType: favoriteMediaTypeSchema,
  })
  .strict();

export type AddFavorite = z.infer<typeof addFavoriteSchema>;

/**
 * Enriched with the catalog's own title/posterPath (via a direct Prisma
 * `include`, same pattern as `PrismaTrackingRepository.findLibraryPage` —
 * there is no separate "CatalogSummary" type in this codebase to reuse, see
 * prisma-favorites.repository.spec.ts's doc comment) so a client never needs
 * a second round-trip to render a favorites list/grid.
 */
export const favoriteResponseSchema = z
  .object({
    id: z.string().uuid(),
    mediaType: favoriteMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    title: z.string().min(1),
    posterPath: z.string().min(1).nullable(),
    createdAt: z.string().datetime(),
  })
  .strict();

export type FavoriteResponse = z.infer<typeof favoriteResponseSchema>;

// ---------------------------------------------------------------------------
// DELETE /api/v1/favorites/:favoriteId
//
// `favoriteId` is the id of the FAVORITE resource itself (not the tmdbId/show
// id) — see remove-favorite.use-case.spec.ts.
// ---------------------------------------------------------------------------

export const favoriteIdParamSchema = z
  .object({
    favoriteId: z.string().uuid(),
  })
  .strict();

export type FavoriteIdParam = z.infer<typeof favoriteIdParamSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/favorites — the caller's favorites, sorted createdAt DESC
// (most recently favorited first). No pagination: favorites is deliberately
// the "simple" sibling of `lists` (InitialPrompt.md decision) — a bounded,
// small-cardinality personal set, not a paginated feed.
// ---------------------------------------------------------------------------

export const listFavoritesResponseSchema = z
  .object({
    items: z.array(favoriteResponseSchema),
  })
  .strict();

export type ListFavoritesResponse = z.infer<typeof listFavoritesResponseSchema>;

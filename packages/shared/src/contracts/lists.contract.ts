import { z } from 'zod';

import { tmdbIdSchema } from './catalog.contract.js';
import { trackStatusSchema } from '../enums/track-status.enum.js';

/**
 * Contracts for the `lists` module: named, ORDERED per-user collections of
 * shows/movies (contrast with `favorites.contract.ts`'s simple, unordered
 * set). Kept in packages/shared so apps/web and apps/api agree on exactly the
 * same wire shapes for every `/api/v1/lists/*` endpoint.
 *
 * Decisions baked into these schemas (do not relax without revisiting the
 * lists feature's design — see the RED-phase test suite under
 * apps/api/src/lists/** and apps/api/test/lists-*.e2e-spec.ts for the full
 * rationale of each):
 *
 *  - Strict user isolation: NONE of these schemas ever carry a `userId`
 *    field — see favorites.contract.ts's identical decision.
 *  - The list itself stays private. A published snapshot uses the distinct
 *    marathon-share contract and never carries an owner's viewing data.
 *  - List name uniqueness is CASE-INSENSITIVE per user (NOTE FOR THE
 *    GREEN-PHASE DEVELOPER: this requires a Prisma migration — see
 *    create-list.use-case.spec.ts and lists.integration-spec.ts's doc
 *    comments — prisma/schema.prisma's `List` model has no such constraint
 *    yet). `createListSchema`/`renameListSchema` do not lower-case `name`
 *    themselves; the uniqueness check and the DB constraint are what enforce
 *    case-insensitivity, not this wire schema.
 *  - Reordering (`reorderListItemsSchema`) is a full replacement: the client
 *    submits the COMPLETE ordered list of item ids it wants, and the server
 *    rewrites position 0..n-1 in a single transaction (see
 *    apps/api/src/lists/domain/reorder-policy.spec.ts and
 *    reorder-list-items.use-case.spec.ts) — there is no partial "move item X
 *    to position Y" endpoint.
 *  - `.strict()` everywhere: an unexpected extra field is rejected with 400
 *    rather than silently ignored — same convention as favorites.contract.ts.
 */

// ---------------------------------------------------------------------------
// Wire-level media type discriminator for lists' HTTP boundary. Deliberately
// lower-case (`show`/`movie`) — see favoriteMediaTypeSchema's doc comment.
// ---------------------------------------------------------------------------

export const listItemMediaTypeSchema = z.enum(['show', 'movie']);

export type ListItemMediaType = z.infer<typeof listItemMediaTypeSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/lists — create a new named list.
// PATCH /api/v1/lists/:listId — rename/redescribe an existing list.
// ---------------------------------------------------------------------------

export const MAX_LIST_NAME_LENGTH = 100;
export const MAX_LIST_DESCRIPTION_LENGTH = 1000;
export const MAX_LIST_COVER_LENGTH = 90 * 1024;

const JPEG_DATA_PREFIX = 'data:image/jpeg;base64,';

/** Bounded raster cover. The same contract protects API writes and local backup reads. */
export const listCoverImageSchema = z
  .string()
  .max(MAX_LIST_COVER_LENGTH)
  .refine((value) => {
    if (value.length > MAX_LIST_COVER_LENGTH || !value.startsWith(JPEG_DATA_PREFIX)) return false;
    const base64 = value.slice(JPEG_DATA_PREFIX.length);
    if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return false;
    const bytes = atob(base64);
    return bytes.startsWith('\xff\xd8\xff') && bytes.endsWith('\xff\xd9');
  }, { message: 'Cover must be a JPEG image.' });

export const createListSchema = z
  .object({
    coverImage: listCoverImageSchema.optional(),
    name: z.string().trim().min(1).max(MAX_LIST_NAME_LENGTH),
    description: z.string().trim().max(MAX_LIST_DESCRIPTION_LENGTH).optional(),
  })
  .strict();

export type CreateList = z.infer<typeof createListSchema>;

/**
 * Renaming can also update the description and replace or remove the cover — kept as a DISTINCT exported schema rather than a reused
 * alias so each endpoint's contract can evolve independently (mirrors
 * tracking.contract.ts keeping `addTrackedItemSchema` and
 * `updateTrackedItemStatusSchema` distinct even where shapes currently
 * overlap).
 */
export const renameListSchema = z
  .object({
    coverImage: listCoverImageSchema.nullable().optional(),
    name: z.string().trim().min(1).max(MAX_LIST_NAME_LENGTH),
    description: z.string().trim().max(MAX_LIST_DESCRIPTION_LENGTH).optional(),
  })
  .strict();

export type RenameList = z.infer<typeof renameListSchema>;

export const listIdParamSchema = z
  .object({
    listId: z.string().uuid(),
  })
  .strict();

export type ListIdParam = z.infer<typeof listIdParamSchema>;

const listProgressSchema = z.object({
  totalUnits: z.number().int().nonnegative(),
  watchedUnits: z.number().int().nonnegative(),
  partial: z.boolean(),
}).strict();

export type ListProgress = z.infer<typeof listProgressSchema>;

export const listDurationSchema = z.object({
  knownMinutes: z.number().int().nonnegative(),
  partial: z.boolean(),
}).strict();

export type ListDuration = z.infer<typeof listDurationSchema>;

export const listListsQuerySchema = z.object({
  progress: z.literal('true').optional(),
  duration: z.literal('true').optional(),
}).strict();

/**
 * Summary shape for `GET /api/v1/lists` (one row per list) and the envelope
 * of `POST`/`PATCH /api/v1/lists(/:listId)`. `itemCount` is a plain count
 * (no N+1 — see prisma-lists.repository.spec.ts), NOT the items array itself;
 * fetching a list's actual items is `GET /api/v1/lists/:listId`'s job
 * (`listDetailResponseSchema` below).
 */
export const listResponseSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().min(1),
    description: z.string().nullable(),
    coverImage: listCoverImageSchema.optional(),
    itemCount: z.number().int().nonnegative(),
    progress: listProgressSchema.optional(),
    duration: listDurationSchema.optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type ListResponse = z.infer<typeof listResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/lists — the caller's lists.
// ---------------------------------------------------------------------------

export const listListsResponseSchema = z
  .object({
    items: z.array(listResponseSchema),
  })
  .strict();

export type ListListsResponse = z.infer<typeof listListsResponseSchema>;

// ---------------------------------------------------------------------------
// POST   /api/v1/lists/:listId/items       — add an item to a list.
// DELETE /api/v1/lists/:listId/items/:itemId
// ---------------------------------------------------------------------------

export const listItemIdParamSchema = z
  .object({
    listId: z.string().uuid(),
    itemId: z.string().uuid(),
  })
  .strict();

export type ListItemIdParam = z.infer<typeof listItemIdParamSchema>;

export const listItemFrenchTitleSchema = z.string().trim().min(1).max(512);
export const listSeasonNumberSchema = z.number().int().min(0).max(2_147_483_647);

export const addListItemSchema = z
  .object({
    tmdbId: tmdbIdSchema,
    mediaType: listItemMediaTypeSchema,
    frenchTitle: listItemFrenchTitleSchema.optional(),
    seasonNumber: listSeasonNumberSchema.describe('For a series only. Omit to add the entire series. 0 denotes specials.').optional(),
  })
  .strict();

export type AddListItem = z.infer<typeof addListItemSchema>;

const listItemViewingSchema = z.object({
  status: trackStatusSchema,
  totalUnits: z.number().int().nonnegative(),
  watchedUnits: z.number().int().nonnegative(),
  knownMinutes: z.number().int().nonnegative(),
  missingDurationCount: z.number().int().nonnegative(),
}).strict();

export type ListItemViewing = z.infer<typeof listItemViewingSchema>;

/**
 * Enriched with the catalog's own title/posterPath, same rationale as
 * favorites.contract.ts's `favoriteResponseSchema` — no "CatalogSummary" type
 * exists in this codebase, enrichment is a direct Prisma `include`.
 */
export const listItemResponseSchema = z
  .object({
    id: z.string().uuid(),
    mediaType: listItemMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    title: z.string().min(1),
    frenchTitle: listItemFrenchTitleSchema.optional(),
    seasonNumber: listSeasonNumberSchema.optional(),
    viewing: listItemViewingSchema.optional(),
    posterPath: z.string().min(1).nullable(),
    position: z.number().int().nonnegative(),
    addedAt: z.string().datetime(),
  })
  .strict();

export type ListItemResponse = z.infer<typeof listItemResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/lists/:listId — a single list with its items, sorted by
// `position` ascending (0..n-1). Read-only: unlike `AddListItemUseCase` /
// `AddFavoriteUseCase`, fetching a list's detail never triggers a catalog
// get-or-sync — it enriches strictly from whatever is ALREADY cached locally
// (see get-list.use-case.spec.ts's doc comment).
// ---------------------------------------------------------------------------

export const listDetailResponseSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().min(1),
    description: z.string().nullable(),
    coverImage: listCoverImageSchema.optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    items: z.array(listItemResponseSchema),
  })
  .strict();

export type ListDetailResponse = z.infer<typeof listDetailResponseSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/lists/:listId/reorder — full replacement of item ordering.
// ---------------------------------------------------------------------------

/**
 * Upper bound mirroring tracking.contract.ts's `MAX_LIBRARY_PAGE_SIZE`
 * rationale: an unbounded array lets a client force an arbitrarily large
 * single request/transaction. 500 is generous relative to any real list.
 */
export const MAX_REORDER_ITEM_IDS = 500;

export const reorderListItemsSchema = z
  .object({
    orderedItemIds: z.array(z.string().uuid()).min(1).max(MAX_REORDER_ITEM_IDS),
  })
  .strict();

export type ReorderListItems = z.infer<typeof reorderListItemsSchema>;

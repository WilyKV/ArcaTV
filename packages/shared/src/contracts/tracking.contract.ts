import { z } from 'zod';

import { tmdbIdSchema } from './catalog.contract.js';
import { trackStatusSchema } from '../enums/track-status.enum.js';

/**
 * Contracts for the `tracking` module: personal progress on a show/movie
 * (a `TrackedItem`) and per-episode watch history (`EpisodeWatch`). Kept in
 * packages/shared so apps/web and apps/api agree on exactly the same wire
 * shapes for every `/api/v1/tracking/*` endpoint.
 *
 * Decisions baked into these schemas (do not relax without revisiting the
 * tracking feature's design — see the RED-phase test suite under
 * apps/api/src/tracking/** and apps/api/test/tracking-*.e2e-spec.ts for the
 * full rationale of each):
 *
 *  - Strict user isolation: NONE of these schemas ever carry a `userId`
 *    field — the authenticated user's id always comes from `@CurrentUser()`
 *    (the JWT `sub` claim), never from the request body/query/path. A
 *    `userId` field on any of these would be a direct IDOR vector.
 *  - One `TrackedItem` per (user, show) or (user, movie) — enforced in the
 *    DB by `@@unique([userId, showId])` / `@@unique([userId, movieId])`
 *    (apps/api/prisma/schema.prisma). `addTrackedItemSchema` is the sole
 *    entry point that can create one; re-submitting the same tmdbId/mediaType
 *    is idempotent (see create-tracked-item.use-case.spec.ts), never a 409.
 *  - Movies never carry an episode progress percentage — `progressResponseSchema`
 *    is a closed, `mediaType`-discriminated union so a client can never
 *    accidentally read a `percent` off a movie or a `status`-only shape off a
 *    show.
 *  - "No next episode" (nothing left to watch, or nothing eligible yet) is an
 *    explicit, valid state — `nextEpisodeResponseSchema.episode` is nullable,
 *    never a 404. See `apps/api/src/tracking/domain/next-episode-policy.ts`'s
 *    spec for the exact selection rule (order by season/episode number,
 *    excluding strictly-future `airDate`, treating a null `airDate` as
 *    already available).
 *  - `.strict()` everywhere: an unexpected extra field (client typo, or a
 *    stray `userId`/`status` a caller tries to smuggle in) is rejected with
 *    400 rather than silently ignored — same convention as catalog.contract.ts.
 */

// ---------------------------------------------------------------------------
// Wire-level media type discriminator for tracking's HTTP boundary.
//
// Deliberately lower-case (`show`/`movie`), matching
// `catalogSearchTypeSchema`'s convention (catalog.contract.ts) — NOT
// `TrackedMediaType`'s upper-case `SHOW`/`MOVIE` (the internal/DB-level
// discriminator, see enums/media-type.enum.ts). The application layer maps
// one to the other explicitly; this schema never mixes them.
// ---------------------------------------------------------------------------

export const trackedItemMediaTypeSchema = z.enum(['show', 'movie']);

export type TrackedItemMediaType = z.infer<typeof trackedItemMediaTypeSchema>;

// ---------------------------------------------------------------------------
// POST /api/v1/tracking/items — add a show/movie to the user's tracking.
// ---------------------------------------------------------------------------

/**
 * Default initial status for a newly tracked item when the caller omits
 * `status` — "planned to watch" (the watchlist state), never
 * auto-advanced to WATCHING/COMPLETED (InitialPrompt.md tracking decision:
 * "pas d'auto-complétion de statut en v1").
 */
export const DEFAULT_TRACKED_ITEM_STATUS = 'PLANNED' as const;

export const addTrackedItemSchema = z
  .object({
    tmdbId: tmdbIdSchema,
    mediaType: trackedItemMediaTypeSchema,
    status: trackStatusSchema.optional().default(DEFAULT_TRACKED_ITEM_STATUS),
  })
  .strict();

export type AddTrackedItem = z.infer<typeof addTrackedItemSchema>;

export const trackedItemResponseSchema = z
  .object({
    id: z.string().uuid(),
    mediaType: trackedItemMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    status: trackStatusSchema,
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type TrackedItemResponse = z.infer<typeof trackedItemResponseSchema>;

// ---------------------------------------------------------------------------
// PATCH /api/v1/tracking/items/:trackedItemId/status
// DELETE /api/v1/tracking/items/:trackedItemId
// GET    /api/v1/tracking/items/:trackedItemId/progress
// GET    /api/v1/tracking/items/:trackedItemId/next-episode
// ---------------------------------------------------------------------------

export const trackedItemIdParamSchema = z
  .object({
    trackedItemId: z.string().uuid(),
  })
  .strict();

export type TrackedItemIdParam = z.infer<typeof trackedItemIdParamSchema>;

export const updateTrackedItemStatusSchema = z
  .object({
    status: trackStatusSchema,
  })
  .strict();

export type UpdateTrackedItemStatus = z.infer<typeof updateTrackedItemStatusSchema>;

// ---------------------------------------------------------------------------
// Episode watch marking.
//
// POST   /api/v1/tracking/episodes/:episodeId/watched
// DELETE /api/v1/tracking/episodes/:episodeId/watched
// ---------------------------------------------------------------------------

export const episodeIdParamSchema = z
  .object({
    episodeId: z.string().uuid(),
  })
  .strict();

export type EpisodeIdParam = z.infer<typeof episodeIdParamSchema>;

/**
 * Bounds on `watchedAt` (security audit Low, data-integrity hardening): a
 * client-supplied timestamp must describe a plausible past watch event, not
 * an arbitrary value.
 *
 *  - Upper bound: `now() + WATCHED_AT_FUTURE_TOLERANCE_MS`. The tolerance is
 *    deliberately non-zero and fixed: it absorbs ordinary clock skew between
 *    the calling client and this server, and timezone-conversion rounding
 *    near a DST boundary — genuine, non-adversarial cases where "now"
 *    computed client-side can legitimately land a little after "now"
 *    server-side. Anything beyond that small margin is not clock skew, it is
 *    a future date, which is nonsensical for "I watched this episode".
 *  - Lower bound: `WATCHED_AT_MIN` (1900-01-01T00:00:00.000Z). No TV episode
 *    was ever watched before television existed; this bound only exists to
 *    reject clearly-absurd values (an epoch-adjacent bug producing 1970 or
 *    earlier, a typo'd year, etc.) — it is intentionally far more permissive
 *    than any real show's earliest air date, since this schema has no way to
 *    know that per-show bound.
 */
export const WATCHED_AT_FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000;
export const WATCHED_AT_MIN = '1900-01-01T00:00:00.000Z';

/**
 * `watchedAt` is optional: the client may supply a past timestamp (retroactive
 * logging — "I watched this last week"); the server defaults to `now()` when
 * omitted (see mark-episode-watched.use-case.spec.ts). Must be a full
 * ISO-8601 datetime (not a bare date) since watch events are timestamped to
 * the second, unlike TMDB's date-only air dates. When present, it must also
 * fall within `[WATCHED_AT_MIN, now() + WATCHED_AT_FUTURE_TOLERANCE_MS]` (see
 * the constants above) — enforced via `.superRefine` so both bounds report
 * against the `watchedAt` field specifically, rather than a top-level/object
 * issue.
 */
export const markEpisodeWatchedBodySchema = z
  .object({
    watchedAt: z.string().datetime().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.watchedAt === undefined) {
      return;
    }
    const watchedAtMs = new Date(value.watchedAt).getTime();
    if (watchedAtMs < new Date(WATCHED_AT_MIN).getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['watchedAt'],
        message: `watchedAt must not be before ${WATCHED_AT_MIN}`,
      });
    }
    if (watchedAtMs > Date.now() + WATCHED_AT_FUTURE_TOLERANCE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['watchedAt'],
        message: 'watchedAt must not be in the future (beyond a small clock-skew tolerance)',
      });
    }
  });

export type MarkEpisodeWatchedBody = z.infer<typeof markEpisodeWatchedBodySchema>;

export const episodeWatchResponseSchema = z
  .object({
    episodeId: z.string().uuid(),
    watchedAt: z.string().datetime(),
  })
  .strict();

export type EpisodeWatchResponse = z.infer<typeof episodeWatchResponseSchema>;

// ---------------------------------------------------------------------------
// Bulk marking, both transactional and naturally idempotent (re-marking never
// duplicates an EpisodeWatch row — UNIQUE(user_id, episode_id) already
// guarantees that at the DB level).
//
// POST /api/v1/tracking/items/:trackedItemId/seasons/:seasonNumber/watched
// POST /api/v1/tracking/items/:trackedItemId/episodes/:episodeId/watched-up-to
// ---------------------------------------------------------------------------

export const markSeasonWatchedParamSchema = z
  .object({
    trackedItemId: z.string().uuid(),
    seasonNumber: z.coerce.number().int().min(0),
  })
  .strict();

export type MarkSeasonWatchedParam = z.infer<typeof markSeasonWatchedParamSchema>;

export const markUpToEpisodeParamSchema = z
  .object({
    trackedItemId: z.string().uuid(),
    episodeId: z.string().uuid(),
  })
  .strict();

export type MarkUpToEpisodeParam = z.infer<typeof markUpToEpisodeParamSchema>;

/** Both bulk-marking endpoints report how many previously-unwatched episodes were newly marked. */
export const bulkMarkWatchedResponseSchema = z
  .object({
    markedCount: z.number().int().nonnegative(),
  })
  .strict();

export type BulkMarkWatchedResponse = z.infer<typeof bulkMarkWatchedResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/tracking/items/:trackedItemId/progress
//
// Closed, `mediaType`-discriminated union: a movie's tracking progress is its
// status alone (no percent — InitialPrompt.md tracking decision: "films : pas
// de progression % (statut seul)"); a show's is watched/total/percent. A
// client branching on `mediaType` can never end up with a value satisfying
// both branches.
// ---------------------------------------------------------------------------

export const showProgressSchema = z
  .object({
    mediaType: z.literal('show'),
    watchedEpisodes: z.number().int().nonnegative(),
    totalEpisodes: z.number().int().nonnegative(),
    /**
     * 0-100. Always 0 when `totalEpisodes` is 0 (division-by-zero guarded at
     * the domain layer, never NaN/Infinity on the wire) — see
     * progress-policy.spec.ts.
     */
    percent: z.number().min(0).max(100),
    ignoredSeasons: z.array(z.number().int().nonnegative()).optional(),
  })
  .strict();

export type ShowProgress = z.infer<typeof showProgressSchema>;

export const movieProgressSchema = z
  .object({
    mediaType: z.literal('movie'),
    status: trackStatusSchema,
  })
  .strict();

export type MovieProgress = z.infer<typeof movieProgressSchema>;

export const progressResponseSchema = z.discriminatedUnion('mediaType', [
  showProgressSchema,
  movieProgressSchema,
]);

export type ProgressResponse = z.infer<typeof progressResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/tracking/items/:trackedItemId/next-episode
//
// "No next episode" (fully caught up, or nothing eligible yet) is an explicit
// valid state: `episode: null`, HTTP 200 — never a 404.
// ---------------------------------------------------------------------------

export const nextEpisodeSummarySchema = z
  .object({
    episodeId: z.string().uuid(),
    seasonNumber: z.number().int().min(0),
    episodeNumber: z.number().int().min(0),
    title: z.string().min(1).nullable(),
    airDate: z.string().date().nullable(),
  })
  .strict();

export type NextEpisodeSummary = z.infer<typeof nextEpisodeSummarySchema>;

export const nextEpisodeResponseSchema = z
  .object({
    episode: nextEpisodeSummarySchema.nullable(),
  })
  .strict();

export type NextEpisodeResponse = z.infer<typeof nextEpisodeResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/tracking/items/:trackedItemId/watched-episodes
//
// Every watched episode id for a tracked show, so the frontend can render a
// checkmark per episode and an "X/Y" per season without one round-trip per
// episode. A movie TrackedItem (no episodes) reports an empty array — an
// explicit, valid state, never a 404. Reuses `trackedItemIdParamSchema` for
// the path param.
// ---------------------------------------------------------------------------

export const watchedEpisodesResponseSchema = z
  .object({
    episodeIds: z.array(z.string().uuid()),
  })
  .strict();

export type WatchedEpisodesResponse = z.infer<typeof watchedEpisodesResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/tracking/items/:trackedItemId/episodes
//
// The full seasons/episodes tree for a tracked show, pre-merged with watch
// status (tranche 2bis of the "fiche série épisodes enrichie" epic). Unlike
// `watchedEpisodesResponseSchema` (a flat array of ids), this response gives
// the frontend everything needed to render a season-by-season checklist in
// one round-trip. Season 0 ("Épisodes spéciaux" in TV Time) is always sorted
// last; regular seasons ascending by seasonNumber; episodes ascending by
// episodeNumber within a season. A movie TrackedItem reports `{ seasons: [] }`.
// Reuses `trackedItemIdParamSchema` for the path param.
// ---------------------------------------------------------------------------

export const showEpisodesViewEpisodeSchema = z
  .object({
    episodeId: z.string().uuid(),
    episodeNumber: z.number().int().min(0),
    title: z.string().min(1).nullable(),
    airDate: z.string().date().nullable(),
    watched: z.boolean(),
  })
  .strict();

export type ShowEpisodesViewEpisode = z.infer<typeof showEpisodesViewEpisodeSchema>;

export const showEpisodesViewSeasonSchema = z
  .object({
    seasonNumber: z.number().int().min(0),
    watchedCount: z.number().int().nonnegative(),
    totalCount: z.number().int().nonnegative(),
    isComplete: z.boolean(),
    episodes: z.array(showEpisodesViewEpisodeSchema),
  })
  .strict();

export type ShowEpisodesViewSeason = z.infer<typeof showEpisodesViewSeasonSchema>;

export const showEpisodesViewResponseSchema = z
  .object({ seasons: z.array(showEpisodesViewSeasonSchema) })
  .strict();

export type ShowEpisodesViewResponse = z.infer<typeof showEpisodesViewResponseSchema>;

/**
 * Path param for `GET /api/v1/tracking/shows/:tmdbId/episodes` — the show's
 * TMDB id, coerced from the string path segment.
 */
export const showTmdbIdParamSchema = z
  .object({ tmdbId: z.coerce.number().int().positive() })
  .strict();

export type ShowTmdbIdParam = z.infer<typeof showTmdbIdParamSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/tracking/library — the user's tracked items, filtered/paginated.
// ---------------------------------------------------------------------------

export const DEFAULT_LIBRARY_PAGE = 1;
export const DEFAULT_LIBRARY_PAGE_SIZE = 20;

/**
 * Upper bound on `pageSize` (same rationale as catalog.contract.ts's
 * `MAX_CATALOG_SEARCH_PAGE`): an unbounded page size lets a client force an
 * arbitrarily large single-query read of another table it has no legitimate
 * UI need for. 100 is generous relative to any real library view.
 */
export const MAX_LIBRARY_PAGE_SIZE = 100;

/**
 * Sort keys the library view can order by: the item title, the user's rating,
 * the watch progress, and the two timestamps (last activity / date added).
 */
export const librarySortSchema = z.enum(['title', 'rating', 'progress', 'updatedAt', 'addedAt']);

export type LibrarySort = z.infer<typeof librarySortSchema>;

export const librarySortOrderSchema = z.enum(['asc', 'desc']);

export type LibrarySortOrder = z.infer<typeof librarySortOrderSchema>;

/** Default ordering: most-recently-active first. */
export const DEFAULT_LIBRARY_SORT = 'updatedAt' as const;
export const DEFAULT_LIBRARY_SORT_ORDER = 'desc' as const;

export const libraryQuerySchema = z
  .object({
    /** Free-text title filter, trimmed and non-empty (a blank filter is not a filter). */
    search: z.string().trim().min(1).max(100).optional(),
    mediaType: trackedItemMediaTypeSchema.optional(),
    /**
     * Interpreted as the EFFECTIVE status (the derived one), matched in SQL
     * against the same CASE ladder as `deriveEffectiveStatus` (L3).
     */
    status: trackStatusSchema.optional(),
    /** Minimum user rating (inclusive), integer 1..10. */
    ratingMin: z.coerce.number().int().min(1).max(10).optional(),
    sort: librarySortSchema.default(DEFAULT_LIBRARY_SORT),
    order: librarySortOrderSchema.default(DEFAULT_LIBRARY_SORT_ORDER),
    page: z.coerce.number().int().positive().default(DEFAULT_LIBRARY_PAGE),
    pageSize: z.coerce.number().int().positive().max(MAX_LIBRARY_PAGE_SIZE).default(DEFAULT_LIBRARY_PAGE_SIZE),
  })
  .strict();

export type LibraryQuery = z.infer<typeof libraryQuerySchema>;

export const libraryItemSchema = z
  .object({
    trackedItemId: z.string().uuid(),
    mediaType: trackedItemMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    title: z.string().min(1),
    posterPath: z.string().min(1).nullable(),
    status: trackStatusSchema,
    /**
     * DERIVED, read-time projection of `status` — NOT a second persisted
     * column. Only the WATCHING <-> COMPLETED pair is ever derived (a WATCHING
     * show whose every KNOWN episode is watched reads as COMPLETED; a COMPLETED
     * show whose total grew past its watched count after a resync reads back as
     * WATCHING — "repasse en cours"). PLANNED/PAUSED/DROPPED and movies always
     * equal `status`. The persisted `status` above is the user's explicit
     * intent and is never mutated by producing this field. See
     * apps/api/src/tracking/domain/derive-effective-status.policy.ts.
     */
    effectiveStatus: trackStatusSchema,
    progress: progressResponseSchema,
    /**
     * The user's rating for this item, integer 1..10. REQUIRED-NULLABLE:
     * `null` is an explicit "not yet rated" state, never an omission — only
     * the key's absence is invalid, not its `null` value.
     */
    rating: z.number().int().min(1).max(10).nullable(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type LibraryItem = z.infer<typeof libraryItemSchema>;

export const libraryResponseSchema = z
  .object({
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    totalItems: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    items: z.array(libraryItemSchema),
  })
  .strict();

export type LibraryResponse = z.infer<typeof libraryResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/tracking/stats — the caller's personal viewing statistics
// (E6 tranche 1). No per-genre breakdown (Show/Movie carry no genre column).
// `totalRuntimeMinutes` always equals `episodesRuntimeMinutes +
// moviesRuntimeMinutes` (enforced one layer up by `GetStatsUseCase`, never
// independently computed here).
// ---------------------------------------------------------------------------

export const statsResponseSchema = z
  .object({
    watchedEpisodeCount: z.number().int().nonnegative(),
    watchedShowCount: z.number().int().nonnegative(),
    watchedMovieCount: z.number().int().nonnegative(),
    episodesRuntimeMinutes: z.number().int().nonnegative(),
    moviesRuntimeMinutes: z.number().int().nonnegative(),
    totalRuntimeMinutes: z.number().int().nonnegative(),
  })
  .strict();

export type StatsResponse = z.infer<typeof statsResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/tracking/today-activity — the caller's watch activity SINCE a
// client-supplied instant (`since`, ISO 8601). Backs the daily-challenges
// progress for cloud-backed users, whose watches live server-side. The client
// passes the start of its LOCAL day so "today" matches the user's timezone,
// never the server's. userId is always the JWT subject (ADR-0009).
// ---------------------------------------------------------------------------

export const todayActivityQuerySchema = z
  .object({
    since: z.string().datetime({ offset: true }),
  })
  .strict();

export type TodayActivityQuery = z.infer<typeof todayActivityQuerySchema>;

export const todayActivityResponseSchema = z
  .object({
    episodesToday: z.number().int().nonnegative(),
    minutesToday: z.number().int().nonnegative(),
  })
  .strict();

export type TodayActivityResponse = z.infer<typeof todayActivityResponseSchema>;

// ---------------------------------------------------------------------------
// GET /api/v1/tracking/upcoming — the "À venir" release calendar (E4).
//
// Upcoming (today-or-later `airDate`) episodes of the caller's tracked shows,
// so the frontend can render a release calendar without one round-trip per
// show. DROPPED shows are excluded (a dropped show's future episodes are not
// "coming up" for that user); movies never appear (they carry no episodes).
// Ordered by `airDate` ascending, then show title / season / episode number
// for a stable calendar. Every episode returned HAS a non-null `airDate` by
// construction (the query filters on it) — unlike the nullable `airDate` in
// `nextEpisodeSummarySchema` / `showEpisodesViewEpisodeSchema`.
// ---------------------------------------------------------------------------

export const DEFAULT_UPCOMING_LIMIT = 50;

/**
 * Upper bound on how many upcoming episodes a single call may return (same
 * rationale as `MAX_LIBRARY_PAGE_SIZE`): an unbounded limit lets a client
 * force an arbitrarily large single-query read. 100 is generous for any real
 * calendar view.
 */
export const MAX_UPCOMING_LIMIT = 100;

export const upcomingQuerySchema = z
  .object({
    limit: z.coerce.number().int().positive().max(MAX_UPCOMING_LIMIT).default(DEFAULT_UPCOMING_LIMIT),
  })
  .strict();

export type UpcomingQuery = z.infer<typeof upcomingQuerySchema>;

export const upcomingEpisodeSchema = z
  .object({
    showTmdbId: tmdbIdSchema,
    showTitle: z.string().min(1),
    posterPath: z.string().min(1).nullable(),
    episodeId: z.string().uuid(),
    seasonNumber: z.number().int().min(0),
    episodeNumber: z.number().int().min(0),
    title: z.string().min(1).nullable(),
    /** Always present here (the endpoint only returns episodes with a known, today-or-later air date). */
    airDate: z.string().date(),
  })
  .strict();

export type UpcomingEpisode = z.infer<typeof upcomingEpisodeSchema>;

export const upcomingEpisodesResponseSchema = z
  .object({
    episodes: z.array(upcomingEpisodeSchema),
  })
  .strict();

export type UpcomingEpisodesResponse = z.infer<typeof upcomingEpisodesResponseSchema>;

import { z } from 'zod';

import { mediaTypeSchema } from '../enums/media-type.enum.js';

/**
 * Contracts for the `catalog` module: TMDB metadata resolution & cache
 * (InitialPrompt.md §5 "Résolution des métadonnées", §7 "catalog (métadonnées
 * TMDB)"). Kept in packages/shared so apps/web and apps/api agree on exactly
 * the same normalized shape for search results, per-entity "fiches", and the
 * discriminated `MatchResult` returned by every resolution use-case.
 *
 * Resolution decisions baked into these schemas (do not relax without
 * revisiting the matching policy):
 *  - Mono-locale fr-FR: no `locale` field anywhere — a single fr-FR metadata
 *    set is cached per entity, there is no per-language variant to select.
 *  - `MatchResult` is a closed, `status`-discriminated union with exactly
 *    four branches. There is no generic "success" shape that silently
 *    degrades into a guess: callers must handle `ambiguous` and
 *    `provider_error` explicitly and can never treat "not found" and
 *    "provider down" the same way — the latter is retryable, the former is
 *    not (that distinction is the single most important thing this file
 *    encodes).
 */

// ---------------------------------------------------------------------------
// Bounded, pre-network-call input validation. The TMDB HTTP client must
// reject malformed input using these schemas *before* ever reaching the
// network (InitialPrompt.md §6 "client TMDB").
// ---------------------------------------------------------------------------

export const tmdbIdSchema = z.number().int().positive();

/**
 * Validates a raw TVDB external id (as found in the M1 import CSV, hence
 * untrusted) *before* it is ever used to build a TMDB `/find/{external_id}`
 * URL. Added as part of the RED-phase fix for the "findByExternalId skips
 * input validation" security finding: `TmdbHttpClient.findByExternalId` must
 * `.parse()` this (or `externalImdbIdSchema`) exactly like `searchByTitle`
 * parses `searchQuerySchema` and `getMovieDetails`/`getShowDetails` parse
 * `tmdbIdSchema`, instead of performing zero validation.
 */
export const externalTvdbIdSchema = z.number().int().positive();

/**
 * Validates a raw IMDB external id (also CSV-sourced/untrusted). TMDB's own
 * IMDB ids are always of the form `tt` followed by one or more digits.
 * See `externalTvdbIdSchema`'s doc comment for why this schema exists.
 */
export const externalImdbIdSchema = z.string().regex(/^tt\d+$/u);

export const MAX_SEARCH_QUERY_LENGTH = 200;

export const searchQuerySchema = z.string().trim().min(1).max(MAX_SEARCH_QUERY_LENGTH);

export const matchYearSchema = z.number().int().min(1870).max(2100).nullable();

// ---------------------------------------------------------------------------
// Normalized search result: a single TMDB search hit, before resolution.
// ---------------------------------------------------------------------------

export const mediaSearchResultSchema = z
  .object({
    tmdbId: tmdbIdSchema,
    title: z.string().min(1),
    originalTitle: z.string().min(1).nullable(),
    year: matchYearSchema,
    posterPath: z.string().min(1).nullable(),
    mediaType: mediaTypeSchema,
  })
  .strict();

export type MediaSearchResult = z.infer<typeof mediaSearchResultSchema>;

// ---------------------------------------------------------------------------
// Per-entity detail records ("fiches"), mirroring the Prisma Show/Season/
// Episode/Movie columns fed by the TMDB client's mapping layer.
// ---------------------------------------------------------------------------

export const showFicheSchema = z
  .object({
    tmdbId: tmdbIdSchema,
    tvdbId: z.number().int().positive().nullable(),
    imdbId: z.string().min(1).nullable(),
    title: z.string().min(1),
    originalTitle: z.string().min(1).nullable(),
    overview: z.string().nullable(),
    posterPath: z.string().min(1).nullable(),
    firstAirDate: z.string().date().nullable(),
  })
  .strict();

export type ShowFiche = z.infer<typeof showFicheSchema>;

export const seasonFicheSchema = z
  .object({
    tmdbId: tmdbIdSchema.nullable(),
    seasonNumber: z.number().int().min(0),
    title: z.string().min(1).nullable(),
    overview: z.string().nullable(),
    posterPath: z.string().min(1).nullable(),
    airDate: z.string().date().nullable(),
  })
  .strict();

export type SeasonFiche = z.infer<typeof seasonFicheSchema>;

export const episodeFicheSchema = z
  .object({
    tmdbId: tmdbIdSchema.nullable(),
    episodeNumber: z.number().int().min(0),
    title: z.string().min(1).nullable(),
    overview: z.string().nullable(),
    airDate: z.string().date().nullable(),
    runtimeMinutes: z.number().int().positive().nullable(),
  })
  .strict();

export type EpisodeFiche = z.infer<typeof episodeFicheSchema>;

export const movieFicheSchema = z
  .object({
    tmdbId: tmdbIdSchema,
    imdbId: z.string().min(1).nullable(),
    title: z.string().min(1),
    originalTitle: z.string().min(1).nullable(),
    overview: z.string().nullable(),
    posterPath: z.string().min(1).nullable(),
    releaseDate: z.string().date().nullable(),
    runtimeMinutes: z.number().int().positive().nullable(),
  })
  .strict();

export type MovieFiche = z.infer<typeof movieFicheSchema>;

// ---------------------------------------------------------------------------
// MatchResult — the discriminated union every resolution use-case returns.
// ---------------------------------------------------------------------------

/**
 * A single plausible-but-not-certain candidate surfaced by the title-matching
 * policy (see apps/api/src/catalog/domain/title-matching-policy.ts). `score`
 * is a policy-internal confidence value in [0, 1]; it is exposed to callers
 * (e.g. a manual-resolution UI ranking candidates for a human to pick from)
 * but its exact scale is an implementation detail of the matching policy, not
 * a cross-system contract — only its bounds are validated here.
 */
export const matchCandidateSchema = z
  .object({
    tmdbId: tmdbIdSchema,
    title: z.string().min(1),
    originalTitle: z.string().min(1).nullable(),
    year: matchYearSchema,
    posterPath: z.string().min(1).nullable(),
    mediaType: mediaTypeSchema,
    score: z.number().min(0).max(1),
  })
  .strict();

export type MatchCandidate = z.infer<typeof matchCandidateSchema>;

export const matchedResultSchema = z
  .object({
    status: z.literal('matched'),
    tmdbId: tmdbIdSchema,
    entityId: z.string().uuid(),
  })
  .strict();

export type MatchedResult = z.infer<typeof matchedResultSchema>;

export const ambiguousResultSchema = z
  .object({
    status: z.literal('ambiguous'),
    candidates: z.array(matchCandidateSchema).min(1),
  })
  .strict();

export type AmbiguousResult = z.infer<typeof ambiguousResultSchema>;

export const notFoundResultSchema = z
  .object({
    status: z.literal('not_found'),
  })
  .strict();

export type NotFoundResult = z.infer<typeof notFoundResultSchema>;

/**
 * `retryable` is the critical field on this branch (see module doc above): a
 * caller (e.g. the import pipeline) must retry a `provider_error` with
 * `retryable: true` later, but must NOT retry (and must surface to the user
 * as a hard failure) one with `retryable: false` — collapsing that
 * distinction is exactly the bug this discriminant exists to prevent.
 */
export const providerErrorResultSchema = z
  .object({
    status: z.literal('provider_error'),
    retryable: z.boolean(),
  })
  .strict();

export type ProviderErrorResult = z.infer<typeof providerErrorResultSchema>;

export const matchResultSchema = z.discriminatedUnion('status', [
  matchedResultSchema,
  ambiguousResultSchema,
  notFoundResultSchema,
  providerErrorResultSchema,
]);

export type MatchResult = z.infer<typeof matchResultSchema>;

// ---------------------------------------------------------------------------
// HTTP-facing contracts for the (not-yet-built) catalog REST endpoints
// (InitialPrompt.md §4 "recherche + ajout manuel v1", §9 "Conception de
// l'API": REST /api/v1, "contrats typés + validation d'entrée systématique",
// "Pagination, tri, filtrage cohérents ; codes HTTP corrects"). These are
// wire contracts only — no controller/DTO/use-case consumes them yet; see
// apps/api/test/catalog-http.e2e-spec.ts and the search-catalog /
// get-movie-details use-case specs for the RED-phase tests that exercise
// them end to end.
// ---------------------------------------------------------------------------

/**
 * The `type` filter accepted by `GET /api/v1/catalog/search?type=...`.
 * Deliberately lower-case (`show`/`movie`/`all`) to match the wire-level
 * query-string convention — NOT `MediaType`'s upper-case `SHOW`/`MOVIE`
 * (an internal/DB-level discriminator, see `enums/media-type.enum.ts`). The
 * two are related but distinct at their respective boundaries: the
 * controller/use-case layer maps one to the other explicitly, this schema
 * never mixes them.
 */
export const catalogSearchTypeSchema = z.enum(['show', 'movie', 'all']);

export type CatalogSearchType = z.infer<typeof catalogSearchTypeSchema>;

export const DEFAULT_CATALOG_SEARCH_PAGE = 1;

/**
 * Upper bound on `page` (security audit / review finding, low severity: an
 * unbounded `page` lets a client request an arbitrarily deep offset — e.g.
 * `page=100000` — forcing the search use-case to build/forward a
 * correspondingly large request to TMDB for every such call, a cheap
 * amplification vector with no legitimate UI use case (no result set this
 * catalog ever returns has anywhere near 500 pages). 500 is a generous
 * ceiling relative to realistic TMDB result-set sizes, chosen to never
 * reject a real user flipping through pages, while still rejecting obviously
 * abusive/nonsensical values with a 400 instead of silently forwarding them.
 */
export const MAX_CATALOG_SEARCH_PAGE = 500;

/**
 * Query params for `GET /api/v1/catalog/search`. `.strict()` so an
 * unexpected extra query param (typo, or a client sending something this
 * endpoint doesn't support) is rejected with 400 instead of silently
 * ignored — same convention as every other `.strict()` schema in this file.
 *
 * `page` is coerced from the raw query string (`"2"`) to a number: HTTP
 * query params always arrive as strings, and `z.coerce.number()` is this
 * repo's existing convention for that boundary (see
 * apps/api/src/common/config/env.schema.ts's `API_PORT_INTERNAL`). Coercion
 * still rejects a non-numeric string (`Number("abc")` is `NaN`, which
 * `z.number()` never accepts), a non-integer/non-positive value, and — per
 * `MAX_CATALOG_SEARCH_PAGE`'s doc comment above — a page beyond that
 * pagination ceiling.
 */
export const searchCatalogQuerySchema = z
  .object({
    query: searchQuerySchema,
    language: z.string().regex(/^[a-z]{2}(?:-[A-Za-z]{2})?$/).optional(),
    type: catalogSearchTypeSchema.default('all'),
    page: z.coerce.number().int().positive().max(MAX_CATALOG_SEARCH_PAGE).default(DEFAULT_CATALOG_SEARCH_PAGE),
  })
  .strict();

export type SearchCatalogQuery = z.infer<typeof searchCatalogQuerySchema>;

/**
 * Normalized, paginated response envelope for `GET /api/v1/catalog/search`
 * (InitialPrompt.md §9). `results` reuses `mediaSearchResultSchema`
 * verbatim — the same normalized search-hit shape `TmdbHttpClient
 * .searchByTitle` already maps into (tmdb-http-client.ts).
 */
export const searchCatalogResultSchema = z
  .object({
    page: z.number().int().positive(),
    totalPages: z.number().int().nonnegative(),
    totalResults: z.number().int().nonnegative(),
    results: z.array(mediaSearchResultSchema),
  })
  .strict();

export type SearchCatalogResult = z.infer<typeof searchCatalogResultSchema>;

/**
 * `:tmdbId` path param, shared by `GET /api/v1/catalog/shows/:tmdbId` and
 * `GET /api/v1/catalog/movies/:tmdbId`. Coerced the same way
 * `searchCatalogQuerySchema.page` is, then bounded by the existing
 * `tmdbIdSchema` (positive integer) so a non-numeric or non-positive path
 * segment is rejected with 400 *before* any network call — mirroring
 * `TmdbHttpClient`'s own `tmdbIdSchema.parse(tmdbId)` guard
 * (tmdb-http-client.ts), just enforced one layer further out, at the HTTP
 * boundary instead of the provider boundary.
 */
export const tmdbIdPathParamSchema = z.coerce.number().int().positive();

export const catalogTmdbIdParamSchema = z
  .object({
    tmdbId: tmdbIdPathParamSchema,
  })
  .strict();

export type CatalogTmdbIdParam = z.infer<typeof catalogTmdbIdParamSchema>;

/**
 * Optional query for the show/movie detail routes: the UI language, so the fiche
 * synopsis can be returned localized (overlay over the base-language catalog).
 * A BCP-47-ish tag ('fr', 'fr-FR', 'en'); omitted → base (en) overview.
 */
export const catalogDetailQuerySchema = z
  .object({
    language: z.string().min(2).max(10).optional(),
  })
  .strict();

export type CatalogDetailQuery = z.infer<typeof catalogDetailQuerySchema>;

export const showSeasonAggregateSchema = z
  .object({
    season: seasonFicheSchema,
    episodes: z.array(episodeFicheSchema),
  })
  .strict();

export type ShowSeasonAggregate = z.infer<typeof showSeasonAggregateSchema>;

/**
 * Response envelope for `GET /api/v1/catalog/shows/:tmdbId`: the full show +
 * every season + every season's episodes — exactly the tree
 * `GetOrSyncShowUseCase` already upserts
 * (apps/api/src/catalog/application/use-cases/get-or-sync-show.use-case.ts).
 * This schema is the HTTP-facing read-side counterpart of that write path.
 *
 * No `attribution`/`source` field is included here (InitialPrompt.md §3
 * TMDB attribution): per the M0 scope decision, crediting TMDB is a
 * front-end (footer) responsibility deferred to M2, not a backend response
 * field — see catalog-http.e2e-spec.ts's header note for the full
 * reasoning. Do not add one speculatively; if a future ticket makes it a
 * backend concern, extend this schema (and its test) then.
 */
export const showAggregateSchema = z
  .object({
    show: showFicheSchema,
    seasons: z.array(showSeasonAggregateSchema),
  })
  .strict();

export type ShowAggregate = z.infer<typeof showAggregateSchema>;

/**
 * Response envelope for `GET /api/v1/catalog/movies/:tmdbId`. Kept as a
 * one-key envelope (`{ movie }`), not a bare `MovieFiche`, so the shape stays
 * extensible without a breaking change to the response's top level —
 * mirrors `showAggregateSchema`'s `{ show, seasons }` envelope instead of a
 * bare `ShowFiche`. See `showAggregateSchema`'s doc comment for why no
 * attribution field is included.
 */
export const movieAggregateSchema = z
  .object({
    movie: movieFicheSchema,
  })
  .strict();

export type MovieAggregate = z.infer<typeof movieAggregateSchema>;

// ---------------------------------------------------------------------------
// Batch catalog summaries (local-first read models)
// ---------------------------------------------------------------------------

/**
 * Upper bound on how many tmdb ids a single batch-summary request may carry.
 * A local-first user's library after a full TV Time import can hold a few
 * hundred shows + movies; 2000 leaves generous head-room while capping the
 * `WHERE tmdbId IN (...)` fan-out (and the request body) at a sane size.
 */
export const MAX_CATALOG_SUMMARY_IDS = 2000;

const catalogSummaryIdListSchema = z.array(tmdbIdSchema).max(MAX_CATALOG_SUMMARY_IDS);

/**
 * Request body for `POST /catalog/summary` — the batch counterpart of the
 * per-id `GET /catalog/shows/:tmdbId` / `GET /catalog/movies/:tmdbId` reads.
 * The local-first read models (library / stats / upcoming) need catalog
 * aggregates for *every* tracked item at once; issuing one GET per item blows
 * the per-IP catalog throttle after a large import. This lets the client fetch
 * them all in a single request. Both lists default to empty so a caller can
 * ask for shows only, movies only, or both.
 */
export const catalogSummaryRequestSchema = z
  .object({
    showTmdbIds: catalogSummaryIdListSchema.default([]),
    movieTmdbIds: catalogSummaryIdListSchema.default([]),
  })
  .strict();

export type CatalogSummaryRequest = z.infer<typeof catalogSummaryRequestSchema>;

/**
 * A single episode carried in a show summary — the minimal per-episode data
 * the client needs to compute progress, watch-time and the upcoming calendar
 * against its own local watch marks. Deliberately leaner than `EpisodeFiche`
 * (no tmdbId/overview): the client keys episodes by (seasonNumber,
 * episodeNumber) via the deterministic composite id, not by episode tmdbId.
 */
export const catalogSummaryEpisodeSchema = z
  .object({
    seasonNumber: z.number().int().min(0),
    episodeNumber: z.number().int().min(0),
    title: z.string().min(1).nullable(),
    airDate: z.string().date().nullable(),
    runtimeMinutes: z.number().int().positive().nullable(),
  })
  .strict();

export type CatalogSummaryEpisode = z.infer<typeof catalogSummaryEpisodeSchema>;

/** Lean show summary: identity + poster + flat episode list, no season metadata. */
export const showSummarySchema = z
  .object({
    tmdbId: tmdbIdSchema,
    title: z.string().min(1),
    posterPath: z.string().min(1).nullable(),
    episodes: z.array(catalogSummaryEpisodeSchema),
  })
  .strict();

export type ShowSummary = z.infer<typeof showSummarySchema>;

/** Lean movie summary: identity + poster + runtime (for watch-time stats). */
export const movieSummarySchema = z
  .object({
    tmdbId: tmdbIdSchema,
    title: z.string().min(1),
    posterPath: z.string().min(1).nullable(),
    runtimeMinutes: z.number().int().positive().nullable(),
  })
  .strict();

export type MovieSummary = z.infer<typeof movieSummarySchema>;

/**
 * Response envelope for `POST /catalog/summary`. Only ids present in the
 * server-side catalog cache appear here: this route reads the cache ONLY (no
 * TMDB sync), so an id the cache has never seen is simply omitted — the client
 * treats a missing summary as "not resolvable right now" and skips it rather
 * than failing the whole view.
 */
export const catalogSummaryResponseSchema = z
  .object({
    shows: z.array(showSummarySchema),
    movies: z.array(movieSummarySchema),
  })
  .strict();

export type CatalogSummaryResponse = z.infer<typeof catalogSummaryResponseSchema>;

// ---------------------------------------------------------------------------
// Discover (trending / recommendations) — Explore page
// ---------------------------------------------------------------------------

/**
 * Response envelope for the Explore page's discovery rows: `GET
 * /catalog/trending` and `GET /catalog/{shows,movies}/:tmdbId/recommendations`.
 * A flat list of the same normalized search hits `GET /catalog/search` returns
 * (so the front-end reuses MediaCard verbatim), with no pagination — these rows
 * surface a curated first screen, not a browsable paginated set.
 */
export const catalogDiscoverResponseSchema = z
  .object({
    results: z.array(mediaSearchResultSchema),
  })
  .strict();

export type CatalogDiscoverResponse = z.infer<typeof catalogDiscoverResponseSchema>;

/**
 * E5 tranche 1 ("Où regarder" — TMDB watch providers). `region` is a 2-letter
 * UPPER-CASE ISO 3166-1 alpha-2 code (TMDB's own convention, e.g. 'FR', 'US');
 * `logoPath` is nullable (never an empty string, mirroring `posterPath`
 * elsewhere in this file) for a provider TMDB has no artwork for.
 */
export const watchProviderSchema = z
  .object({
    providerId: z.number().int().positive(),
    name: z.string().min(1),
    logoPath: z.string().min(1).nullable(),
  })
  .strict();

export type WatchProvider = z.infer<typeof watchProviderSchema>;

/**
 * Response envelope for `GET /api/v1/catalog/{shows,movies}/:tmdbId/watch-providers`.
 * `link`/empty `flatrate`/`rent`/`buy` is a normal outcome (region absent
 * upstream), never an error.
 */
export const watchProvidersResponseSchema = z
  .object({
    region: z.string().regex(/^[A-Z]{2}$/u),
    link: z.string().url().nullable(),
    flatrate: z.array(watchProviderSchema),
    rent: z.array(watchProviderSchema),
    buy: z.array(watchProviderSchema),
  })
  .strict();

export type WatchProvidersResponse = z.infer<typeof watchProvidersResponseSchema>;

/** Query params for the watch-providers routes: `region` defaults to 'FR'. */
export const watchProvidersQuerySchema = z
  .object({
    region: z.string().regex(/^[A-Z]{2}$/u).default('FR'),
  })
  .strict();

export type WatchProvidersQuery = z.infer<typeof watchProvidersQuerySchema>;

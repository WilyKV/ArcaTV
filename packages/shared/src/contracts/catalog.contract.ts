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

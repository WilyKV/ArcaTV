import {
  catalogDiscoverResponseSchema,
  catalogSummaryResponseSchema,
  movieAggregateSchema,
  searchCatalogResultSchema,
  showAggregateSchema,
  watchProvidersResponseSchema,
  type CatalogDiscoverResponse,
  type CatalogSearchType,
  type CatalogSummaryResponse,
  type MovieAggregate,
  type SearchCatalogResult,
  type ShowAggregate,
  type WatchProvidersResponse,
} from '@arcatv/shared';

import i18n from '../../../i18n/index.js';
import { apiRequestParsed } from '../client.js';

/** Current UI language, sent to the detail routes so the fiche synopsis is localized. */
function currentLanguage(): string {
  return i18n.language;
}

export interface SearchCatalogQuery {
  readonly query: string;
  readonly type?: CatalogSearchType;
  readonly page?: number;
  readonly language?: string;
}

function buildSearchQuery(query: SearchCatalogQuery): Record<string, string | number | undefined> {
  const params: Record<string, string | number | undefined> = { query: query.query };
  if (query.type !== undefined) params['type'] = query.type;
  if (query.page !== undefined) params['page'] = query.page;
  if (query.language !== undefined) params['language'] = query.language;
  return params;
}

export async function searchCatalog(query: SearchCatalogQuery): Promise<SearchCatalogResult> {
  return apiRequestParsed(searchCatalogResultSchema, '/catalog/search', {
    auth: true,
    query: buildSearchQuery(query),
  });
}

export async function searchHistoryTitle(query: SearchCatalogQuery): Promise<SearchCatalogResult> {
  return apiRequestParsed(searchCatalogResultSchema, '/catalog/history-search', {
    auth: true,
    method: 'POST',
    body: buildSearchQuery(query),
  });
}

export async function getShow(tmdbId: number): Promise<ShowAggregate> {
  return apiRequestParsed(showAggregateSchema, `/catalog/shows/${tmdbId}`, {
    auth: true,
    query: { language: currentLanguage() },
  });
}

export async function getMovie(tmdbId: number): Promise<MovieAggregate> {
  return apiRequestParsed(movieAggregateSchema, `/catalog/movies/${tmdbId}`, {
    auth: true,
    query: { language: currentLanguage() },
  });
}

/**
 * Batch counterpart of getShow/getMovie: fetches lean summaries for a whole
 * tracked library in one request (audit infra-cost #1). Backs the local-first
 * read models (library/stats/upcoming) so they no longer issue one catalog GET
 * per tracked item. Reads the server cache only; ids the cache has never seen
 * are simply absent from the response.
 */
export async function getCatalogSummary(
  showTmdbIds: readonly number[],
  movieTmdbIds: readonly number[],
): Promise<CatalogSummaryResponse> {
  return apiRequestParsed(catalogSummaryResponseSchema, '/catalog/summary', {
    auth: true,
    method: 'POST',
    body: { showTmdbIds: [...showTmdbIds], movieTmdbIds: [...movieTmdbIds] },
  });
}

/** Explore page's "du moment" row: TMDB cross-media trending this week. */
export async function getTrending(): Promise<CatalogDiscoverResponse> {
  return apiRequestParsed(catalogDiscoverResponseSchema, '/catalog/trending', { auth: true });
}

/** Explore page's preference-based row: TMDB "more like this" for a seed title. */
export async function getRecommendations(
  mediaType: 'show' | 'movie',
  tmdbId: number,
): Promise<CatalogDiscoverResponse> {
  const kind = mediaType === 'show' ? 'shows' : 'movies';
  return apiRequestParsed(catalogDiscoverResponseSchema, `/catalog/${kind}/${tmdbId}/recommendations`, { auth: true });
}

export async function getWatchProviders(
  mediaType: 'show' | 'movie',
  tmdbId: number,
  region?: string,
): Promise<WatchProvidersResponse> {
  const kind = mediaType === 'show' ? 'shows' : 'movies';
  const query: Record<string, string | number | undefined> = {};
  if (region !== undefined) query['region'] = region;
  return apiRequestParsed(watchProvidersResponseSchema, `/catalog/${kind}/${tmdbId}/watch-providers`, {
    auth: true,
    query,
  });
}

import type { MediaSearchResult } from '@bingelog/shared';

import type { CatalogMediaType } from '../ports/catalog-media-type.js';

/**
 * Aggregates a paginated TMDB title search across `show`/`movie`/`all`
 * (InitialPrompt.md §4/§9), backing `GET /api/v1/catalog/search`. Unlike
 * `ResolveMediaByTitleUseCase`/`GetOrSyncShowUseCase` (internal callers,
 * error-as-value), this use-case is called directly by `CatalogController`
 * and *throws* `TmdbUnavailableError` on provider failure — see
 * search-catalog.use-case.spec.ts's header note for the full rationale.
 *
 * `type: 'all'` aggregation (a deliberate v1 approximation, not TMDB's own
 * `/search/multi` semantics): call the provider once for SHOW and once for
 * MOVIE at the SAME requested page, then concatenate results (shows first),
 * sum `totalResults`, and take the max `totalPages`.
 */

export interface SearchCatalogPage {
  page: number;
  totalPages: number;
  totalResults: number;
  results: MediaSearchResult[];
}

export interface SearchCatalogTmdbProviderPort {
  searchByTitle(query: { title: string; mediaType: CatalogMediaType; page: number }): Promise<SearchCatalogPage>;
}

export interface SearchCatalogQuery {
  query: string;
  type: 'show' | 'movie' | 'all';
  page: number;
}

export interface SearchCatalogUseCaseDeps {
  tmdbProvider: SearchCatalogTmdbProviderPort;
}

export class SearchCatalogUseCase {
  constructor(private readonly deps: SearchCatalogUseCaseDeps) {}

  execute(query: SearchCatalogQuery): Promise<SearchCatalogPage> {
    if (query.type === 'all') {
      return this.searchAll(query);
    }
    const mediaType: CatalogMediaType = query.type === 'show' ? 'SHOW' : 'MOVIE';
    return this.deps.tmdbProvider.searchByTitle({ title: query.query, mediaType, page: query.page });
  }

  private async searchAll(query: SearchCatalogQuery): Promise<SearchCatalogPage> {
    // Sequential (not Promise.all): a SHOW failure must short-circuit and
    // never call MOVIE (see the "provider failure" describe block in the spec).
    const showPage = await this.deps.tmdbProvider.searchByTitle({
      title: query.query,
      mediaType: 'SHOW',
      page: query.page,
    });
    const moviePage = await this.deps.tmdbProvider.searchByTitle({
      title: query.query,
      mediaType: 'MOVIE',
      page: query.page,
    });

    return {
      page: query.page,
      totalPages: Math.max(showPage.totalPages, moviePage.totalPages),
      totalResults: showPage.totalResults + moviePage.totalResults,
      results: [...showPage.results, ...moviePage.results],
    };
  }
}

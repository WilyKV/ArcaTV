import type { SearchCatalogQuery, SearchCatalogResult } from '@bingelog/shared';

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
 *
 * KNOWN DEBT (review m7, deliberately NOT changed here — Blue phase must not
 * alter observable behavior): `page`/`totalPages` under `type: 'all'` are
 * approximate. Taking `max(showPage.totalPages, moviePage.totalPages)` while
 * concatenating BOTH pages' `results` under a single `page` number means a
 * client paginating page 2, 3, ... over `type: 'all'` does not see a true
 * merged/re-paginated ordering (e.g. page 2 can repeat items already
 * implied "seen" by page 1's counts, depending on each media type's own
 * result density) — acceptable for v1 (per this file's header rationale) but
 * not a faithful pagination contract. Tracked for M2: either replicate
 * TMDB's own `/search/multi` semantics, or interleave/re-paginate the two
 * result sets before slicing a page out of the merged, deduplicated list.
 *
 * review m3/m4: `SearchCatalogQuery`/`SearchCatalogResult` are
 * `@bingelog/shared`'s own wire contracts for this exact endpoint
 * (catalog.contract.ts) — structurally identical to what this file used to
 * redeclare locally as `SearchCatalogPage`/a same-shaped `SearchCatalogQuery`
 * interface, which only invited the two to drift. Reused verbatim here
 * instead.
 */

export interface SearchCatalogTmdbProviderPort {
  searchByTitle(query: { title: string; mediaType: CatalogMediaType; page: number }): Promise<SearchCatalogResult>;
}

export interface SearchCatalogUseCaseDeps {
  tmdbProvider: SearchCatalogTmdbProviderPort;
}

export class SearchCatalogUseCase {
  constructor(private readonly deps: SearchCatalogUseCaseDeps) {}

  execute(query: SearchCatalogQuery): Promise<SearchCatalogResult> {
    if (query.type === 'all') {
      return this.searchAll(query);
    }
    const mediaType: CatalogMediaType = query.type === 'show' ? 'SHOW' : 'MOVIE';
    return this.deps.tmdbProvider.searchByTitle({ title: query.query, mediaType, page: query.page });
  }

  private async searchAll(query: SearchCatalogQuery): Promise<SearchCatalogResult> {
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

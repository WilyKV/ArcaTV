import type { SearchCatalogQuery, SearchCatalogResult } from '@arcatv/shared';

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
 * `@arcatv/shared`'s own wire contracts for this exact endpoint
 * (catalog.contract.ts) — structurally identical to what this file used to
 * redeclare locally as `SearchCatalogPage`/a same-shaped `SearchCatalogQuery`
 * interface, which only invited the two to drift. Reused verbatim here
 * instead.
 */

interface PaginatedTitleSearch {
  title: string;
  page: number;
  year?: number;
  language?: string;
}

export interface SearchCatalogTmdbProviderPort {
  searchByTitle(query: PaginatedTitleSearch & { mediaType: CatalogMediaType }): Promise<SearchCatalogResult>;
}

function splitReleaseYear(query: string): { title: string; year: number; explicit: boolean } | null {
  const text = query.trim();
  const suffix = /^(.+?)(?:\s*\((\d{4})\)|(?:\s*[,–-]\s*|\s+)(\d{4}))$/u.exec(text);
  const prefix = suffix === null ? /^(\d{4})\s+(.+)$/u.exec(text) : null;
  const title = (suffix?.[1] ?? prefix?.[2])?.trim();
  const year = Number(suffix?.[2] ?? suffix?.[3] ?? prefix?.[1]);
  if (!title || !(year >= 1870 && year <= new Date().getUTCFullYear() + 10)) return null;
  return { title, year, explicit: suffix?.[2] !== undefined };
}

export interface SearchCatalogUseCaseDeps {
  tmdbProvider: SearchCatalogTmdbProviderPort;
}

export class SearchCatalogUseCase {
  constructor(private readonly deps: SearchCatalogUseCaseDeps) {}

  async execute(query: SearchCatalogQuery): Promise<SearchCatalogResult> {
    const search: PaginatedTitleSearch = {
      title: query.query,
      page: query.page,
      ...(query.language !== undefined ? { language: query.language } : {}),
    };
    const withYear = splitReleaseYear(query.query);
    if (withYear === null) return this.search(query.type, search);

    const filtered = await this.search(query.type, { ...search, title: withYear.title, year: withYear.year });
    // With no match, a bare trailing number may be part of the title.
    if (filtered.totalResults === 0 && !withYear.explicit) return this.search(query.type, search);
    return filtered;
  }

  private async search(type: SearchCatalogQuery['type'], query: PaginatedTitleSearch): Promise<SearchCatalogResult> {
    if (type !== 'all') {
      return this.deps.tmdbProvider.searchByTitle({ ...query, mediaType: type === 'show' ? 'SHOW' : 'MOVIE' });
    }
    // A show request failure short-circuits the combined search.
    const showPage = await this.deps.tmdbProvider.searchByTitle({ ...query, mediaType: 'SHOW' });
    const moviePage = await this.deps.tmdbProvider.searchByTitle({ ...query, mediaType: 'MOVIE' });

    return {
      page: query.page,
      totalPages: Math.max(showPage.totalPages, moviePage.totalPages),
      totalResults: showPage.totalResults + moviePage.totalResults,
      results: [...showPage.results, ...moviePage.results],
    };
  }
}

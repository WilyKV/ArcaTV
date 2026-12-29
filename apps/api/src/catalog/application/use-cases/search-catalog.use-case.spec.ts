import { describe, expect, it, jest } from '@jest/globals';

import { TmdbUnavailableError } from '../../domain/errors.js';
import { SearchCatalogUseCase } from './search-catalog.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * `search-catalog.use-case.ts` does not exist yet — this whole file is RED
 * until it is created (Jest/ts-jest will fail to resolve the import above).
 *
 * This backs `GET /api/v1/catalog/search` (InitialPrompt.md §4 "recherche +
 * ajout manuel v1", §9 "API REST /api/v1": pagination cohérente, erreurs
 * normalisées RFC 7807). Expected contract for the (not-yet-written)
 * production code:
 *
 *   interface SearchCatalogQuery {
 *     query: string;                    // already validated (non-empty, bounded)
 *     type: 'show' | 'movie' | 'all';   // matches @arcatv/shared's CatalogSearchType
 *     page: number;                     // already validated (positive integer)
 *   }
 *
 *   interface SearchCatalogPage {
 *     page: number;
 *     totalPages: number;
 *     totalResults: number;
 *     results: MediaSearchResult[];     // @arcatv/shared, verbatim
 *   }
 *
 *   // Deliberately distinct from resolve-media-by-title.use-case.ts's
 *   // `ResolveByTitleTmdbSearchPort`: that port returns a flat hit array with
 *   // no pagination (it only needs *candidates* for the matching policy).
 *   // This port must additionally thread `page` through to TMDB and surface
 *   // its `page`/`total_pages`/`total_results` fields (which
 *   // TmdbHttpClient.searchByTitle / TmdbSearchResponse currently discard —
 *   // extend TmdbHttpClient itself, or add a dedicated method, and update
 *   // this port's adapter accordingly).
 *   interface SearchCatalogTmdbProviderPort {
 *     // Resolves with one media-type's page of TMDB search results, or
 *     // *throws* TmdbUnavailableError. Never throws MediaNotFoundError: an
 *     // empty result set is a normal, successful search outcome (TMDB's own
 *     // /search/* endpoints never 404), not "not found".
 *     searchByTitle(query: {
 *       title: string;
 *       mediaType: 'SHOW' | 'MOVIE';
 *       page: number;
 *     }): Promise<SearchCatalogPage>;
 *   }
 *
 *   class SearchCatalogUseCase {
 *     constructor(deps: { tmdbProvider: SearchCatalogTmdbProviderPort });
 *
 *     // DESIGN CHOICE (documented per the task brief): unlike
 *     // ResolveMediaByTitleUseCase / GetOrSyncShowUseCase — which report
 *     // provider failure as a *value* (MatchResult / GetOrSyncShowResult)
 *     // because their callers are internal (the future M1 import pipeline) —
 *     // this use-case is called directly by an HTTP controller
 *     // (CatalogController, not yet written) and *throws* the domain error
 *     // (TmdbUnavailableError) instead. CatalogErrorFilter (already written,
 *     // see catalog-error.filter.ts / catalog-error.filter.spec.ts) is the
 *     // natural place to turn a thrown error into a problem+json HTTP
 *     // response; re-wrapping it into a "provider_error" value here would
 *     // just force the controller to re-inspect a `status` field and throw
 *     // anyway to get that mapping — pure indirection with no benefit. Every
 *     // resolution use-case that stays purely internal keeps the
 *     // error-as-value convention; every use-case a controller calls
 *     // directly should throw. This is the line between the two styles.
 *     execute(query: SearchCatalogQuery): Promise<SearchCatalogPage>;
 *   }
 *
 * `type: 'all'` aggregation convention (a deliberate, documented v1
 * approximation — TMDB's own combined `/search/multi` semantics are not
 * replicated here): call the provider once for SHOW and once for MOVIE at the
 * SAME requested `page`, then:
 *   - `results`      = [...showPage.results, ...moviePage.results] (shows first)
 *   - `totalResults` = showPage.totalResults + moviePage.totalResults
 *   - `totalPages`   = max(showPage.totalPages, moviePage.totalPages)
 *   - `page`         = the requested page, unchanged
 * If revisited post-v1 (e.g. once total volumes matter), reconsider a true
 * interleaved/re-paginated merge — out of scope for this MVP batch.
 */

interface SearchHit {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  posterPath: string | null;
  mediaType: 'SHOW' | 'MOVIE';
}

interface SearchCatalogPage {
  page: number;
  totalPages: number;
  totalResults: number;
  results: SearchHit[];
}

function buildPage(overrides: Partial<SearchCatalogPage> = {}): SearchCatalogPage {
  return { page: 1, totalPages: 0, totalResults: 0, results: [], ...overrides };
}

function createDeps() {
  const tmdbProvider = {
    searchByTitle: jest.fn(
      (_query: { title: string; mediaType: 'SHOW' | 'MOVIE'; page: number }): Promise<SearchCatalogPage> =>
        Promise.resolve(buildPage()),
    ),
  };

  return { tmdbProvider };
}

function createUseCase(deps: ReturnType<typeof createDeps>): SearchCatalogUseCase {
  return new SearchCatalogUseCase(deps);
}

describe('SearchCatalogUseCase', () => {
  it.each(['Dune 2021', 'Dune (2021)', 'Dune, 2021', '2021 Dune'])('passes the year and language separately for %s', async (query) => {
    const deps = createDeps();
    deps.tmdbProvider.searchByTitle.mockResolvedValue(buildPage({ page: 2, totalPages: 3, totalResults: 41 }));
    await createUseCase(deps).execute({ query, type: 'all', language: 'fr', page: 2 });
    expect(deps.tmdbProvider.searchByTitle.mock.calls).toEqual([
      [{ title: 'Dune', language: 'fr', page: 2, year: 2021, mediaType: 'SHOW' }],
      [{ title: 'Dune', language: 'fr', page: 2, year: 2021, mediaType: 'MOVIE' }],
    ]);
  });

  it('tries the literal title if a trailing year yields no match', async () => {
    const deps = createDeps();
    await createUseCase(deps).execute({ query: 'Wonder Woman 1984', type: 'movie', page: 1 });
    expect(deps.tmdbProvider.searchByTitle).toHaveBeenNthCalledWith(1, {
      title: 'Wonder Woman', mediaType: 'MOVIE', page: 1, year: 1984,
    });
    expect(deps.tmdbProvider.searchByTitle).toHaveBeenNthCalledWith(2, {
      title: 'Wonder Woman 1984', mediaType: 'MOVIE', page: 1,
    });
  });

  it('keeps an all-numeric title literal', async () => {
    const deps = createDeps();
    await createUseCase(deps).execute({ query: '1917', type: 'movie', page: 1 });
    expect(deps.tmdbProvider.searchByTitle.mock.calls).toEqual([[{ title: '1917', mediaType: 'MOVIE', page: 1 }]]);
  });

  describe('type: "show"', () => {
    it('should call the TMDB provider exactly once with mediaType SHOW and return its page verbatim', async () => {
      const deps = createDeps();
      const showHit: SearchHit = {
        tmdbId: 1399,
        title: 'Game of Thrones',
        originalTitle: 'Game of Thrones',
        year: 2011,
        posterPath: '/poster.jpg',
        mediaType: 'SHOW',
      };
      deps.tmdbProvider.searchByTitle.mockResolvedValue(
        buildPage({ page: 1, totalPages: 1, totalResults: 1, results: [showHit] }),
      );
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ query: 'Game of Thrones', type: 'show', page: 1 });

      expect(deps.tmdbProvider.searchByTitle).toHaveBeenCalledTimes(1);
      expect(deps.tmdbProvider.searchByTitle).toHaveBeenCalledWith({
        title: 'Game of Thrones',
        mediaType: 'SHOW',
        page: 1,
      });
      expect(result).toEqual({ page: 1, totalPages: 1, totalResults: 1, results: [showHit] });
    });
  });

  describe('type: "movie"', () => {
    it('should call the TMDB provider exactly once with mediaType MOVIE and return its page verbatim', async () => {
      const deps = createDeps();
      const movieHit: SearchHit = {
        tmdbId: 438631,
        title: 'Dune',
        originalTitle: 'Dune',
        year: 2021,
        posterPath: '/poster.jpg',
        mediaType: 'MOVIE',
      };
      deps.tmdbProvider.searchByTitle.mockResolvedValue(
        buildPage({ page: 2, totalPages: 5, totalResults: 97, results: [movieHit] }),
      );
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ query: 'Dune', type: 'movie', page: 2 });

      expect(deps.tmdbProvider.searchByTitle).toHaveBeenCalledTimes(1);
      expect(deps.tmdbProvider.searchByTitle).toHaveBeenCalledWith({
        title: 'Dune',
        mediaType: 'MOVIE',
        page: 2,
      });
      expect(result).toEqual({ page: 2, totalPages: 5, totalResults: 97, results: [movieHit] });
    });
  });

  describe('type: "all"', () => {
    it('should call the provider once for SHOW and once for MOVIE, at the same requested page', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ query: 'Dune', type: 'all', page: 3 });

      expect(deps.tmdbProvider.searchByTitle).toHaveBeenCalledTimes(2);
      expect(deps.tmdbProvider.searchByTitle).toHaveBeenCalledWith({
        title: 'Dune',
        mediaType: 'SHOW',
        page: 3,
      });
      expect(deps.tmdbProvider.searchByTitle).toHaveBeenCalledWith({
        title: 'Dune',
        mediaType: 'MOVIE',
        page: 3,
      });
    });

    it('should concatenate results (shows first, then movies) and sum totalResults / take the max totalPages', async () => {
      const deps = createDeps();
      const showHit: SearchHit = {
        tmdbId: 1399,
        title: 'Dune (the show)',
        originalTitle: null,
        year: 2011,
        posterPath: null,
        mediaType: 'SHOW',
      };
      const movieHit: SearchHit = {
        tmdbId: 438631,
        title: 'Dune',
        originalTitle: 'Dune',
        year: 2021,
        posterPath: '/poster.jpg',
        mediaType: 'MOVIE',
      };
      deps.tmdbProvider.searchByTitle.mockImplementation(
        (query: { title: string; mediaType: 'SHOW' | 'MOVIE'; page: number }) =>
          Promise.resolve(
            query.mediaType === 'SHOW'
              ? buildPage({ page: 1, totalPages: 1, totalResults: 1, results: [showHit] })
              : buildPage({ page: 1, totalPages: 4, totalResults: 40, results: [movieHit] }),
          ),
      );
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ query: 'Dune', type: 'all', page: 1 });

      expect(result).toEqual({
        page: 1,
        totalPages: 4,
        totalResults: 41,
        results: [showHit, movieHit],
      });
    });

    it('should return an empty results array with totalResults 0 when neither SHOW nor MOVIE match anything', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ query: 'Completely Unknown Xyz', type: 'all', page: 1 });

      expect(result).toEqual({ page: 1, totalPages: 0, totalResults: 0, results: [] });
    });
  });

  describe('provider failure', () => {
    it('should let a TmdbUnavailableError from the SHOW/MOVIE search propagate (never swallow it into a value)', async () => {
      const deps = createDeps();
      deps.tmdbProvider.searchByTitle.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      await expect(useCase.execute({ query: 'Dune', type: 'show', page: 1 })).rejects.toBeInstanceOf(
        TmdbUnavailableError,
      );
    });

    it('should short-circuit type "all" on the first provider failure and never call the second media type', async () => {
      const deps = createDeps();
      deps.tmdbProvider.searchByTitle.mockRejectedValueOnce(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      await expect(useCase.execute({ query: 'Dune', type: 'all', page: 1 })).rejects.toBeInstanceOf(
        TmdbUnavailableError,
      );
      expect(deps.tmdbProvider.searchByTitle).toHaveBeenCalledTimes(1);
    });

    it('should preserve the retryable flag on the propagated error', async () => {
      const deps = createDeps();
      deps.tmdbProvider.searchByTitle.mockRejectedValue(new TmdbUnavailableError(false));
      const useCase = createUseCase(deps);

      await expect(useCase.execute({ query: 'Dune', type: 'movie', page: 1 })).rejects.toMatchObject({
        retryable: false,
      });
    });
  });
});

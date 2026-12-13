import { describe, expect, it } from 'vitest';

import {
  DEFAULT_CATALOG_SEARCH_PAGE,
  MAX_CATALOG_SEARCH_PAGE,
  MAX_SEARCH_QUERY_LENGTH,
  catalogTmdbIdParamSchema,
  episodeFicheSchema,
  matchCandidateSchema,
  matchResultSchema,
  mediaSearchResultSchema,
  movieAggregateSchema,
  movieFicheSchema,
  searchCatalogQuerySchema,
  searchCatalogResultSchema,
  searchQuerySchema,
  seasonFicheSchema,
  showAggregateSchema,
  showFicheSchema,
  tmdbIdSchema,
} from '../src/contracts/catalog.contract.js';

const VALID_CANDIDATE = {
  tmdbId: 42,
  title: 'Dune',
  originalTitle: 'Dune',
  year: 2021,
  posterPath: '/poster.jpg',
  mediaType: 'MOVIE',
  score: 0.97,
} as const;

describe('tmdbIdSchema', () => {
  it('accepts a positive integer', () => {
    expect(tmdbIdSchema.safeParse(42).success).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects %j', (value) => {
    expect(tmdbIdSchema.safeParse(value).success).toBe(false);
  });
});

describe('searchQuerySchema', () => {
  it('accepts a well-formed, trimmed query', () => {
    const result = searchQuerySchema.safeParse('  Dune  ');
    expect(result.success).toBe(true);
    expect(result.success && result.data).toBe('Dune');
  });

  it('rejects an empty query', () => {
    expect(searchQuerySchema.safeParse('').success).toBe(false);
  });

  it('rejects a whitespace-only query', () => {
    expect(searchQuerySchema.safeParse('   ').success).toBe(false);
  });

  it(`rejects a query longer than ${MAX_SEARCH_QUERY_LENGTH} characters (bounded input, InitialPrompt.md §6)`, () => {
    const tooLong = 'x'.repeat(MAX_SEARCH_QUERY_LENGTH + 1);
    expect(searchQuerySchema.safeParse(tooLong).success).toBe(false);
  });

  it(`accepts a query exactly ${MAX_SEARCH_QUERY_LENGTH} characters long`, () => {
    const exact = 'x'.repeat(MAX_SEARCH_QUERY_LENGTH);
    expect(searchQuerySchema.safeParse(exact).success).toBe(true);
  });
});

describe('mediaSearchResultSchema', () => {
  it('accepts a well-formed SHOW search result', () => {
    const result = mediaSearchResultSchema.safeParse({
      tmdbId: 1399,
      title: 'Game of Thrones',
      originalTitle: 'Game of Thrones',
      year: 2011,
      posterPath: '/poster.jpg',
      mediaType: 'SHOW',
    });

    expect(result.success).toBe(true);
  });

  it('accepts null for optional/unknown fields (originalTitle, year, posterPath)', () => {
    const result = mediaSearchResultSchema.safeParse({
      tmdbId: 1,
      title: 'Untitled',
      originalTitle: null,
      year: null,
      posterPath: null,
      mediaType: 'MOVIE',
    });

    expect(result.success).toBe(true);
  });

  it('rejects a payload missing the mediaType discriminator', () => {
    const { mediaType: _omit, ...withoutMediaType } = {
      tmdbId: 1,
      title: 'Untitled',
      originalTitle: null,
      year: null,
      posterPath: null,
      mediaType: 'MOVIE',
    };

    expect(mediaSearchResultSchema.safeParse(withoutMediaType).success).toBe(false);
  });

  it('rejects an unknown mediaType value', () => {
    expect(
      mediaSearchResultSchema.safeParse({
        tmdbId: 1,
        title: 'Untitled',
        originalTitle: null,
        year: null,
        posterPath: null,
        mediaType: 'ALBUM',
      }).success,
    ).toBe(false);
  });

  it('rejects a payload with an unexpected extra field (.strict())', () => {
    expect(
      mediaSearchResultSchema.safeParse({
        tmdbId: 1,
        title: 'Untitled',
        originalTitle: null,
        year: null,
        posterPath: null,
        mediaType: 'MOVIE',
        locale: 'fr-FR',
      }).success,
    ).toBe(false);
  });
});

describe('showFicheSchema', () => {
  const VALID_SHOW = {
    tmdbId: 1399,
    tvdbId: 121361,
    imdbId: 'tt0944947',
    title: 'Game of Thrones',
    originalTitle: 'Game of Thrones',
    overview: 'Nine noble families fight for control.',
    posterPath: '/poster.jpg',
    firstAirDate: '2011-04-17',
  };

  it('accepts a fully populated show fiche', () => {
    expect(showFicheSchema.safeParse(VALID_SHOW).success).toBe(true);
  });

  it('accepts null tvdbId/imdbId/overview/posterPath/firstAirDate (not every show has every external id)', () => {
    expect(
      showFicheSchema.safeParse({
        ...VALID_SHOW,
        tvdbId: null,
        imdbId: null,
        overview: null,
        posterPath: null,
        firstAirDate: null,
      }).success,
    ).toBe(true);
  });

  it('rejects a non-date-formatted firstAirDate', () => {
    expect(showFicheSchema.safeParse({ ...VALID_SHOW, firstAirDate: '17/04/2011' }).success).toBe(
      false,
    );
  });

  it('rejects an extra unexpected field (.strict())', () => {
    expect(showFicheSchema.safeParse({ ...VALID_SHOW, locale: 'fr-FR' }).success).toBe(false);
  });
});

describe('seasonFicheSchema', () => {
  it('accepts a well-formed season fiche keyed by seasonNumber', () => {
    expect(
      seasonFicheSchema.safeParse({
        tmdbId: 3624,
        seasonNumber: 1,
        title: 'Season 1',
        overview: null,
        posterPath: null,
        airDate: '2011-04-17',
      }).success,
    ).toBe(true);
  });

  it('accepts seasonNumber 0 (specials)', () => {
    expect(
      seasonFicheSchema.safeParse({
        tmdbId: null,
        seasonNumber: 0,
        title: 'Specials',
        overview: null,
        posterPath: null,
        airDate: null,
      }).success,
    ).toBe(true);
  });

  it('rejects a negative seasonNumber', () => {
    expect(
      seasonFicheSchema.safeParse({
        tmdbId: null,
        seasonNumber: -1,
        title: null,
        overview: null,
        posterPath: null,
        airDate: null,
      }).success,
    ).toBe(false);
  });
});

describe('episodeFicheSchema', () => {
  it('accepts a well-formed episode fiche keyed by episodeNumber', () => {
    expect(
      episodeFicheSchema.safeParse({
        tmdbId: 63056,
        episodeNumber: 1,
        title: 'Winter Is Coming',
        overview: null,
        airDate: '2011-04-17',
        runtimeMinutes: 62,
      }).success,
    ).toBe(true);
  });

  it('rejects a zero or negative runtimeMinutes', () => {
    expect(
      episodeFicheSchema.safeParse({
        tmdbId: null,
        episodeNumber: 1,
        title: null,
        overview: null,
        airDate: null,
        runtimeMinutes: 0,
      }).success,
    ).toBe(false);
  });
});

describe('movieFicheSchema', () => {
  const VALID_MOVIE = {
    tmdbId: 438631,
    imdbId: 'tt1160419',
    title: 'Dune',
    originalTitle: 'Dune',
    overview: 'Paul Atreides...',
    posterPath: '/poster.jpg',
    releaseDate: '2021-09-15',
    runtimeMinutes: 155,
  };

  it('accepts a fully populated movie fiche', () => {
    expect(movieFicheSchema.safeParse(VALID_MOVIE).success).toBe(true);
  });

  it('rejects a movie fiche missing the required tmdbId', () => {
    const { tmdbId: _omit, ...withoutTmdbId } = VALID_MOVIE;
    expect(movieFicheSchema.safeParse(withoutTmdbId).success).toBe(false);
  });
});

describe('matchCandidateSchema', () => {
  it('accepts a well-formed candidate with score in [0, 1]', () => {
    expect(matchCandidateSchema.safeParse(VALID_CANDIDATE).success).toBe(true);
  });

  it.each([-0.01, 1.01])('rejects a score of %j (out of the [0, 1] bound)', (score) => {
    expect(matchCandidateSchema.safeParse({ ...VALID_CANDIDATE, score }).success).toBe(false);
  });
});

/**
 * `MatchResult` is the contract every catalog resolution use-case returns
 * (see apps/api/src/catalog/application/use-cases). It must stay a closed,
 * `status`-discriminated union: a caller pattern-matching on `status` should
 * never be able to end up with a value that satisfies more than one branch,
 * and `provider_error`/`retryable` must never be confused with `not_found`.
 */
describe('matchResultSchema (discriminated MatchResult)', () => {
  it('accepts a "matched" result with tmdbId + entityId', () => {
    const result = matchResultSchema.safeParse({
      status: 'matched',
      tmdbId: 42,
      entityId: '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe('matched');
    }
  });

  it('accepts an "ambiguous" result carrying at least one candidate', () => {
    const result = matchResultSchema.safeParse({
      status: 'ambiguous',
      candidates: [VALID_CANDIDATE],
    });

    expect(result.success).toBe(true);
  });

  it('rejects an "ambiguous" result with an empty candidates array (there must be something plausible to be ambiguous about)', () => {
    expect(
      matchResultSchema.safeParse({ status: 'ambiguous', candidates: [] }).success,
    ).toBe(false);
  });

  it('accepts a "not_found" result with no extra fields', () => {
    expect(matchResultSchema.safeParse({ status: 'not_found' }).success).toBe(true);
  });

  it('rejects a "not_found" result carrying a stray tmdbId (must be exactly {status})', () => {
    expect(matchResultSchema.safeParse({ status: 'not_found', tmdbId: 42 }).success).toBe(false);
  });

  it('accepts a "provider_error" result with retryable=true', () => {
    expect(
      matchResultSchema.safeParse({ status: 'provider_error', retryable: true }).success,
    ).toBe(true);
  });

  it('accepts a "provider_error" result with retryable=false', () => {
    expect(
      matchResultSchema.safeParse({ status: 'provider_error', retryable: false }).success,
    ).toBe(true);
  });

  it('rejects a "provider_error" result missing retryable (the retryable/non-retryable distinction is mandatory, never implicit)', () => {
    expect(matchResultSchema.safeParse({ status: 'provider_error' }).success).toBe(false);
  });

  it('rejects an unknown status literal', () => {
    expect(matchResultSchema.safeParse({ status: 'partial_match' }).success).toBe(false);
  });

  it('rejects a "matched" result that also carries an ambiguous-branch field (candidates) — branches must not mix', () => {
    expect(
      matchResultSchema.safeParse({
        status: 'matched',
        tmdbId: 42,
        entityId: '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e',
        candidates: [VALID_CANDIDATE],
      }).success,
    ).toBe(false);
  });

  it('rejects a "matched" result with a non-uuid entityId', () => {
    expect(
      matchResultSchema.safeParse({ status: 'matched', tmdbId: 42, entityId: 'not-a-uuid' })
        .success,
    ).toBe(false);
  });
});

/**
 * Wire contracts for the not-yet-built `GET /api/v1/catalog/search` endpoint
 * (InitialPrompt.md §4/§9). These schemas are real, implemented here in
 * packages/shared (not a RED-phase stub) — the endpoint/controller/use-case
 * that will consume them is what's still missing (see
 * apps/api/test/catalog-http.e2e-spec.ts and
 * apps/api/src/catalog/application/use-cases/search-catalog.use-case.spec.ts).
 */
describe('searchCatalogQuerySchema', () => {
  it('accepts a fully specified query (query + type + page)', () => {
    const result = searchCatalogQuerySchema.safeParse({ query: 'Dune', type: 'movie', page: 2 });
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({ query: 'Dune', type: 'movie', page: 2 });
  });

  it(`defaults type to "all" and page to ${DEFAULT_CATALOG_SEARCH_PAGE} when omitted`, () => {
    const result = searchCatalogQuerySchema.safeParse({ query: 'Dune' });
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual({
      query: 'Dune',
      type: 'all',
      page: DEFAULT_CATALOG_SEARCH_PAGE,
    });
  });

  it('coerces a raw query-string page ("2") to the number 2', () => {
    const result = searchCatalogQuerySchema.safeParse({ query: 'Dune', page: '2' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.page).toBe(2);
  });

  it('rejects a missing query', () => {
    expect(searchCatalogQuerySchema.safeParse({ type: 'all' }).success).toBe(false);
  });

  it('rejects an empty query', () => {
    expect(searchCatalogQuerySchema.safeParse({ query: '' }).success).toBe(false);
  });

  it(`rejects a query longer than ${MAX_SEARCH_QUERY_LENGTH} characters`, () => {
    expect(
      searchCatalogQuerySchema.safeParse({ query: 'x'.repeat(MAX_SEARCH_QUERY_LENGTH + 1) })
        .success,
    ).toBe(false);
  });

  it('rejects an unknown type value', () => {
    expect(searchCatalogQuerySchema.safeParse({ query: 'Dune', type: 'album' }).success).toBe(
      false,
    );
  });

  it.each([0, -1, 1.5, 'abc'])('rejects a page of %j', (page) => {
    expect(searchCatalogQuerySchema.safeParse({ query: 'Dune', page }).success).toBe(false);
  });

  /**
   * Pagination ceiling (security audit / review finding, low severity): an
   * unbounded `page` lets a client request an arbitrarily deep offset (e.g.
   * `page=100000`), a cheap amplification vector against the TMDB-backed
   * search use-case with no legitimate UI use case. `MAX_CATALOG_SEARCH_PAGE`
   * (500) is the documented ceiling — see its doc comment in
   * catalog.contract.ts.
   */
  it(`accepts a page exactly at the pagination ceiling (${MAX_CATALOG_SEARCH_PAGE})`, () => {
    const result = searchCatalogQuerySchema.safeParse({ query: 'Dune', page: MAX_CATALOG_SEARCH_PAGE });
    expect(result.success).toBe(true);
    expect(result.success && result.data.page).toBe(MAX_CATALOG_SEARCH_PAGE);
  });

  it.each([MAX_CATALOG_SEARCH_PAGE + 1, 100_000])(
    `rejects a page beyond the pagination ceiling of ${MAX_CATALOG_SEARCH_PAGE} (%j)`,
    (page) => {
      expect(searchCatalogQuerySchema.safeParse({ query: 'Dune', page }).success).toBe(false);
    },
  );

  it('rejects an unexpected extra query param (.strict())', () => {
    expect(
      searchCatalogQuerySchema.safeParse({ query: 'Dune', locale: 'fr-FR' }).success,
    ).toBe(false);
  });
});

describe('searchCatalogResultSchema', () => {
  const VALID_HIT = {
    tmdbId: 1399,
    title: 'Game of Thrones',
    originalTitle: 'Game of Thrones',
    year: 2011,
    posterPath: '/poster.jpg',
    mediaType: 'SHOW',
  } as const;

  it('accepts a well-formed paginated envelope', () => {
    expect(
      searchCatalogResultSchema.safeParse({
        page: 1,
        totalPages: 3,
        totalResults: 42,
        results: [VALID_HIT],
      }).success,
    ).toBe(true);
  });

  it('accepts an empty results array with totalResults 0 (a valid "nothing matched" response)', () => {
    expect(
      searchCatalogResultSchema.safeParse({
        page: 1,
        totalPages: 0,
        totalResults: 0,
        results: [],
      }).success,
    ).toBe(true);
  });

  it('rejects a negative totalResults', () => {
    expect(
      searchCatalogResultSchema.safeParse({
        page: 1,
        totalPages: 0,
        totalResults: -1,
        results: [],
      }).success,
    ).toBe(false);
  });

  it('rejects a malformed hit inside results (delegates to mediaSearchResultSchema)', () => {
    const { tmdbId: _omit, ...malformedHit } = VALID_HIT;
    expect(
      searchCatalogResultSchema.safeParse({
        page: 1,
        totalPages: 1,
        totalResults: 1,
        results: [malformedHit],
      }).success,
    ).toBe(false);
  });

  it('rejects an unexpected extra top-level field (.strict())', () => {
    expect(
      searchCatalogResultSchema.safeParse({
        page: 1,
        totalPages: 0,
        totalResults: 0,
        results: [],
        query: 'Dune',
      }).success,
    ).toBe(false);
  });
});

describe('catalogTmdbIdParamSchema', () => {
  it('coerces a raw path-param string ("1399") to the number 1399', () => {
    const result = catalogTmdbIdParamSchema.safeParse({ tmdbId: '1399' });
    expect(result.success).toBe(true);
    expect(result.success && result.data.tmdbId).toBe(1399);
  });

  it.each(['0', '-1', 'abc', '1.5'])('rejects a tmdbId of %j', (tmdbId) => {
    expect(catalogTmdbIdParamSchema.safeParse({ tmdbId }).success).toBe(false);
  });

  it('rejects an unexpected extra path param (.strict())', () => {
    expect(catalogTmdbIdParamSchema.safeParse({ tmdbId: '1399', extra: '1' }).success).toBe(
      false,
    );
  });
});

describe('showAggregateSchema', () => {
  const VALID_SHOW = {
    tmdbId: 1399,
    tvdbId: 121361,
    imdbId: 'tt0944947',
    title: 'Game of Thrones',
    originalTitle: 'Game of Thrones',
    overview: 'Nine noble families fight for control.',
    posterPath: '/poster.jpg',
    firstAirDate: '2011-04-17',
  };
  const VALID_SEASON = {
    tmdbId: 3624,
    seasonNumber: 1,
    title: 'Season 1',
    overview: null,
    posterPath: null,
    airDate: '2011-04-17',
  };
  const VALID_EPISODE = {
    tmdbId: 63056,
    episodeNumber: 1,
    title: 'Winter Is Coming',
    overview: null,
    airDate: '2011-04-17',
    runtimeMinutes: 62,
  };

  it('accepts a well-formed show + seasons + episodes aggregate', () => {
    expect(
      showAggregateSchema.safeParse({
        show: VALID_SHOW,
        seasons: [{ season: VALID_SEASON, episodes: [VALID_EPISODE] }],
      }).success,
    ).toBe(true);
  });

  it('accepts a show with zero seasons', () => {
    expect(showAggregateSchema.safeParse({ show: VALID_SHOW, seasons: [] }).success).toBe(true);
  });

  it('rejects an unexpected extra top-level field (.strict()) — e.g. no speculative attribution field', () => {
    expect(
      showAggregateSchema.safeParse({
        show: VALID_SHOW,
        seasons: [],
        attribution: { source: 'tmdb' },
      }).success,
    ).toBe(false);
  });

  it('rejects an extra unexpected field inside a season entry (.strict())', () => {
    expect(
      showAggregateSchema.safeParse({
        show: VALID_SHOW,
        seasons: [{ season: VALID_SEASON, episodes: [VALID_EPISODE], extra: 'nope' }],
      }).success,
    ).toBe(false);
  });
});

describe('movieAggregateSchema', () => {
  const VALID_MOVIE = {
    tmdbId: 438631,
    imdbId: 'tt1160419',
    title: 'Dune',
    originalTitle: 'Dune',
    overview: 'Paul Atreides...',
    posterPath: '/poster.jpg',
    releaseDate: '2021-09-15',
    runtimeMinutes: 155,
  };

  it('accepts a well-formed movie envelope', () => {
    expect(movieAggregateSchema.safeParse({ movie: VALID_MOVIE }).success).toBe(true);
  });

  it('rejects an unexpected extra top-level field (.strict())', () => {
    expect(
      movieAggregateSchema.safeParse({ movie: VALID_MOVIE, source: 'tmdb' }).success,
    ).toBe(false);
  });
});

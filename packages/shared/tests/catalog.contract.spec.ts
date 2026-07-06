import { describe, expect, it } from 'vitest';

import {
  MAX_SEARCH_QUERY_LENGTH,
  episodeFicheSchema,
  matchCandidateSchema,
  matchResultSchema,
  mediaSearchResultSchema,
  movieFicheSchema,
  searchQuerySchema,
  seasonFicheSchema,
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

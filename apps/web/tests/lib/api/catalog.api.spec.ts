/**
 * RED phase — T4a (Module C, front, catalog search).
 *
 * Production code under test does not exist yet:
 *   - src/lib/api/endpoints/catalog.api.ts (searchCatalog)
 *
 * Mocking strategy: mock the network layer directly via `mockFetch` (see
 * tests/helpers/fetch.ts), mirroring the pattern used by
 * src/lib/api/endpoints/tracking.api.ts (getLibrary): a thin
 * `apiRequestParsed` wrapper plus a query-builder that omits `undefined`
 * keys instead of sending empty values. Assertions read the recorded call
 * log (`callLogFor`) to inspect the built URL's query string, and verify a
 * non-2xx response is surfaced as an `ApiError` carrying the RFC7807
 * `code` — in particular a 503 from the upstream TMDB integration, which
 * the catalog contract documents as `TMDB_UNAVAILABLE`.
 *
 * `searchCatalog`'s input shape mirrors `SearchCatalogQuery` minus the
 * server-applied defaults (`type` defaults to 'all', `page` defaults to 1
 * server-side per `searchCatalogQuerySchema`), so the client only sends the
 * params the caller actually provided.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MediaType, type MovieAggregate, type SearchCatalogResult, type ShowAggregate } from '@bingelog/shared';

import { getMovie, getShow, searchCatalog } from '../../../src/lib/api/endpoints/catalog.api.js';
import { ApiError } from '../../../src/lib/api/errors.js';
import { jsonResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

const sampleResult: SearchCatalogResult = {
  page: 1,
  totalPages: 1,
  totalResults: 1,
  results: [
    {
      tmdbId: 1399,
      title: 'Game of Thrones',
      originalTitle: 'Game of Thrones',
      year: 2011,
      posterPath: '/poster.jpg',
      mediaType: MediaType.SHOW,
    },
  ],
};

// --- T4b additions below: getShow / getMovie (fiches média) --------------

const sampleShowAggregate: ShowAggregate = {
  show: {
    tmdbId: 1399,
    tvdbId: null,
    imdbId: null,
    title: 'Game of Thrones',
    originalTitle: 'Game of Thrones',
    overview: 'Nine noble families fight for control of the mythical land of Westeros.',
    posterPath: '/poster.jpg',
    firstAirDate: '2011-04-17',
  },
  seasons: [
    {
      season: {
        tmdbId: 3624,
        seasonNumber: 1,
        title: 'Season 1',
        overview: null,
        posterPath: null,
        airDate: '2011-04-17',
      },
      episodes: [
        {
          tmdbId: 63056,
          episodeNumber: 1,
          title: 'Winter Is Coming',
          overview: null,
          airDate: '2011-04-17',
          runtimeMinutes: 62,
        },
      ],
    },
  ],
};

const sampleMovieAggregate: MovieAggregate = {
  movie: {
    tmdbId: 603,
    imdbId: 'tt0133093',
    title: 'The Matrix',
    originalTitle: 'The Matrix',
    overview: 'A computer hacker learns from mysterious rebels about the true nature of his reality.',
    posterPath: '/matrix-poster.jpg',
    releaseDate: '1999-03-30',
    runtimeMinutes: 136,
  },
};

describe('catalog.api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('searchCatalog', () => {
    it('should call GET /catalog/search with the query param set to the given search text', async () => {
      const { callLogFor } = mockFetch({ 'GET /catalog/search': jsonResponse(200, sampleResult) });

      await searchCatalog({ query: 'thrones' });

      const [call] = callLogFor('GET /catalog/search');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/catalog/search');
      expect(url.searchParams.get('query')).toBe('thrones');
    });

    it('should pass type and page as query params when both are provided', async () => {
      const { callLogFor } = mockFetch({ 'GET /catalog/search': jsonResponse(200, sampleResult) });

      await searchCatalog({ query: 'thrones', type: 'show', page: 2 });

      const [call] = callLogFor('GET /catalog/search');
      const url = new URL(call!.url);
      expect(url.searchParams.get('type')).toBe('show');
      expect(url.searchParams.get('page')).toBe('2');
    });

    it('should omit type and page from the query string when not provided, letting the server apply its defaults', async () => {
      const { callLogFor } = mockFetch({ 'GET /catalog/search': jsonResponse(200, sampleResult) });

      await searchCatalog({ query: 'thrones' });

      const [call] = callLogFor('GET /catalog/search');
      const url = new URL(call!.url);
      expect(url.searchParams.has('type')).toBe(false);
      expect(url.searchParams.has('page')).toBe(false);
    });

    it('should return the parsed search result when the request succeeds', async () => {
      mockFetch({ 'GET /catalog/search': jsonResponse(200, sampleResult) });

      const result = await searchCatalog({ query: 'thrones' });

      expect(result).toEqual(sampleResult);
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /catalog/search': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(searchCatalog({ query: 'thrones' })).rejects.toBeInstanceOf(ApiError);
    });

    it('should throw an ApiError carrying the TMDB_UNAVAILABLE code when the upstream TMDB integration is down (503)', async () => {
      mockFetch({
        'GET /catalog/search': problemResponse(503, {
          title: 'Service Unavailable',
          code: 'TMDB_UNAVAILABLE',
        }),
      });

      await expect(searchCatalog({ query: 'thrones' })).rejects.toMatchObject({ code: 'TMDB_UNAVAILABLE' });
    });
  });

  describe('getShow', () => {
    it('should call GET /catalog/shows/:tmdbId with the given tmdbId in the path', async () => {
      const { callLogFor } = mockFetch({ 'GET /catalog/shows/1399': jsonResponse(200, sampleShowAggregate) });

      await getShow(1399);

      const [call] = callLogFor('GET /catalog/shows/1399');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/catalog/shows/1399');
    });

    it('should return the parsed show aggregate (show + seasons + episodes) when the request succeeds', async () => {
      mockFetch({ 'GET /catalog/shows/1399': jsonResponse(200, sampleShowAggregate) });

      const result = await getShow(1399);

      expect(result).toEqual(sampleShowAggregate);
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /catalog/shows/1399': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(getShow(1399)).rejects.toBeInstanceOf(ApiError);
    });

    it('should throw an ApiError carrying the MEDIA_NOT_FOUND code when the show does not exist (404)', async () => {
      mockFetch({
        'GET /catalog/shows/1399': problemResponse(404, { title: 'Not Found', code: 'MEDIA_NOT_FOUND' }),
      });

      await expect(getShow(1399)).rejects.toMatchObject({ code: 'MEDIA_NOT_FOUND' });
    });

    it('should throw an ApiError carrying the TMDB_UNAVAILABLE code when the upstream TMDB integration is down (503)', async () => {
      mockFetch({
        'GET /catalog/shows/1399': problemResponse(503, {
          title: 'Service Unavailable',
          code: 'TMDB_UNAVAILABLE',
        }),
      });

      await expect(getShow(1399)).rejects.toMatchObject({ code: 'TMDB_UNAVAILABLE' });
    });
  });

  describe('getMovie', () => {
    it('should call GET /catalog/movies/:tmdbId with the given tmdbId in the path', async () => {
      const { callLogFor } = mockFetch({ 'GET /catalog/movies/603': jsonResponse(200, sampleMovieAggregate) });

      await getMovie(603);

      const [call] = callLogFor('GET /catalog/movies/603');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/catalog/movies/603');
    });

    it('should return the parsed movie aggregate when the request succeeds', async () => {
      mockFetch({ 'GET /catalog/movies/603': jsonResponse(200, sampleMovieAggregate) });

      const result = await getMovie(603);

      expect(result).toEqual(sampleMovieAggregate);
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /catalog/movies/603': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(getMovie(603)).rejects.toBeInstanceOf(ApiError);
    });

    it('should throw an ApiError carrying the MEDIA_NOT_FOUND code when the movie does not exist (404)', async () => {
      mockFetch({
        'GET /catalog/movies/603': problemResponse(404, { title: 'Not Found', code: 'MEDIA_NOT_FOUND' }),
      });

      await expect(getMovie(603)).rejects.toMatchObject({ code: 'MEDIA_NOT_FOUND' });
    });

    it('should throw an ApiError carrying the TMDB_UNAVAILABLE code when the upstream TMDB integration is down (503)', async () => {
      mockFetch({
        'GET /catalog/movies/603': problemResponse(503, {
          title: 'Service Unavailable',
          code: 'TMDB_UNAVAILABLE',
        }),
      });

      await expect(getMovie(603)).rejects.toMatchObject({ code: 'TMDB_UNAVAILABLE' });
    });
  });
});

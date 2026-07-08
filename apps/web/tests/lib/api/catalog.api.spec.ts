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

import { MediaType, type SearchCatalogResult } from '@bingelog/shared';

import { searchCatalog } from '../../../src/lib/api/endpoints/catalog.api.js';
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
});

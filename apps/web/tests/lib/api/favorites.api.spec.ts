/**
 * RED phase — T6a (Module C, front, FAVORIS — couche endpoints).
 *
 * Production code under test does not exist yet:
 *   - src/lib/api/endpoints/favorites.api.ts (addFavorite, listFavorites, removeFavorite)
 *
 * Mocking strategy: mock the network layer directly via `mockFetch` (see
 * tests/helpers/fetch.ts), matching the pattern used for
 * tests/lib/api/tracking.api.spec.ts. Assertions read the recorded call log
 * (`callLogFor`) to inspect the built URL's path and headers, since these
 * three functions are expected to be thin wrappers around
 * `apiRequestParsed`/`apiRequest`, same convention as
 * src/lib/api/endpoints/tracking.api.ts.
 *
 * `removeFavorite` deliberately does NOT go through `apiRequestParsed`: a
 * successful DELETE returns 204 with no body (`apiRequest` resolves to
 * `undefined` for a 204 response per src/lib/api/client.ts's
 * `performRequest`), so there is no schema to parse — `removeFavorite` is
 * expected to resolve to `void`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AddFavorite, FavoriteResponse, ListFavoritesResponse } from '@bingelog/shared';

import { addFavorite, listFavorites, removeFavorite } from '../../../src/lib/api/endpoints/favorites.api.js';
import { ApiError } from '../../../src/lib/api/errors.js';
import { tokenStore } from '../../../src/lib/auth/token-store.js';
import { emptyResponse, getRequestHeader, jsonResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

const FAVORITE_ID = '11111111-1111-4111-8111-111111111111';

const sampleFavorite: FavoriteResponse = {
  id: FAVORITE_ID,
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Game of Thrones',
  posterPath: '/poster.jpg',
  createdAt: new Date().toISOString(),
};

const sampleListResponse: ListFavoritesResponse = { items: [sampleFavorite] };

describe('favorites.api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    tokenStore.clear();
  });

  describe('listFavorites', () => {
    it('should call GET /favorites', async () => {
      const { callLogFor } = mockFetch({ 'GET /favorites': jsonResponse(200, sampleListResponse) });

      await listFavorites();

      const [call] = callLogFor('GET /favorites');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/favorites');
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'GET /favorites': jsonResponse(200, sampleListResponse) });

      await listFavorites();

      const [call] = callLogFor('GET /favorites');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed list of favorites when the request succeeds', async () => {
      mockFetch({ 'GET /favorites': jsonResponse(200, sampleListResponse) });

      const result = await listFavorites();

      expect(result).toEqual(sampleListResponse);
    });

    it('should return an empty items array when the user has no favorites', async () => {
      mockFetch({ 'GET /favorites': jsonResponse(200, { items: [] }) });

      const result = await listFavorites();

      expect(result).toEqual({ items: [] });
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /favorites': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(listFavorites()).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('addFavorite', () => {
    it('should call POST /favorites with tmdbId and mediaType in the body', async () => {
      const { callLogFor } = mockFetch({ 'POST /favorites': jsonResponse(201, sampleFavorite) });
      const input: AddFavorite = { tmdbId: 1399, mediaType: 'show' };

      await addFavorite(input);

      const [call] = callLogFor('POST /favorites');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/favorites');
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ tmdbId: 1399, mediaType: 'show' });
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'POST /favorites': jsonResponse(201, sampleFavorite) });

      await addFavorite({ tmdbId: 1399, mediaType: 'show' });

      const [call] = callLogFor('POST /favorites');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed favorite response when the request succeeds (201)', async () => {
      mockFetch({ 'POST /favorites': jsonResponse(201, sampleFavorite) });

      const result = await addFavorite({ tmdbId: 1399, mediaType: 'show' });

      expect(result).toEqual(sampleFavorite);
    });

    it('should return the parsed favorite response when the server responds idempotently (200)', async () => {
      mockFetch({ 'POST /favorites': jsonResponse(200, sampleFavorite) });

      const result = await addFavorite({ tmdbId: 1399, mediaType: 'show' });

      expect(result).toEqual(sampleFavorite);
    });

    it('should throw an ApiError carrying the MEDIA_NOT_FOUND code when the tmdbId does not resolve (404)', async () => {
      mockFetch({ 'POST /favorites': problemResponse(404, { title: 'Not Found', code: 'MEDIA_NOT_FOUND' }) });

      await expect(addFavorite({ tmdbId: 999999, mediaType: 'show' })).rejects.toMatchObject({
        code: 'MEDIA_NOT_FOUND',
      });
    });

    it('should throw an ApiError when the request fails validation (400)', async () => {
      mockFetch({ 'POST /favorites': problemResponse(400, { title: 'Bad Request', code: 'VALIDATION_ERROR' }) });

      await expect(addFavorite({ tmdbId: 1399, mediaType: 'show' })).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('removeFavorite', () => {
    it('should call DELETE /favorites/:favoriteId with the given favoriteId in the path', async () => {
      const { callLogFor } = mockFetch({ [`DELETE /favorites/${FAVORITE_ID}`]: emptyResponse(204) });

      await removeFavorite(FAVORITE_ID);

      const [call] = callLogFor(`DELETE /favorites/${FAVORITE_ID}`);
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain(`/favorites/${FAVORITE_ID}`);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ [`DELETE /favorites/${FAVORITE_ID}`]: emptyResponse(204) });

      await removeFavorite(FAVORITE_ID);

      const [call] = callLogFor(`DELETE /favorites/${FAVORITE_ID}`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should resolve to undefined (void) when the request succeeds with a 204 and no body', async () => {
      mockFetch({ [`DELETE /favorites/${FAVORITE_ID}`]: emptyResponse(204) });

      const result = await removeFavorite(FAVORITE_ID);

      expect(result).toBeUndefined();
    });

    it('should throw an ApiError carrying the FAVORITE_NOT_FOUND code when the favorite does not exist (404)', async () => {
      mockFetch({
        [`DELETE /favorites/${FAVORITE_ID}`]: problemResponse(404, {
          title: 'Not Found',
          code: 'FAVORITE_NOT_FOUND',
        }),
      });

      await expect(removeFavorite(FAVORITE_ID)).rejects.toMatchObject({ code: 'FAVORITE_NOT_FOUND' });
    });

    it('should throw an ApiError when the request fails generically', async () => {
      mockFetch({ [`DELETE /favorites/${FAVORITE_ID}`]: problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(removeFavorite(FAVORITE_ID)).rejects.toBeInstanceOf(ApiError);
    });
  });
});

/**
 * RED phase — T6b (Module C, front, NOTES ⭐ — couche endpoints), targets
 * show/movie only (season/episode out of scope for this tranche).
 *
 * Production code under test does not exist yet:
 *   - src/lib/api/endpoints/ratings.api.ts (getRatingByTarget, upsertRating, deleteRating)
 *
 * Mocking strategy: mock the network layer directly via `mockFetch` (see
 * tests/helpers/fetch.ts), matching the pattern used for
 * tests/lib/api/favorites.api.spec.ts. Assertions read the recorded call log
 * (`callLogFor`) to inspect the built URL's path/query and headers, since
 * these three functions are expected to be thin wrappers around
 * `apiRequestParsed`/`apiRequest`, same convention as
 * src/lib/api/endpoints/tracking.api.ts.
 *
 * IMPORTANT server behaviour asserted here: GET /ratings/by-target returns a
 * 404 RATING_NOT_FOUND when the caller has not rated the target (never a
 * bare 200-null body, see @bingelog/shared's ratings.contract.ts). This
 * endpoint function does NOT swallow that 404 — it must propagate the
 * ApiError unchanged. Turning it into a `null` success state is the HOOK's
 * job (see tests/features/ratings/use-rating.spec.tsx), not this thin
 * wrapper's.
 *
 * `deleteRating` deliberately does NOT go through `apiRequestParsed`: a
 * successful DELETE returns 204 with no body (`apiRequest` resolves to
 * `undefined` for a 204 response per src/lib/api/client.ts's
 * `performRequest`), so there is no schema to parse — `deleteRating` is
 * expected to resolve to `void`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RatingResponse } from '@bingelog/shared';

import type { UpsertRatingInput } from '../../../src/lib/api/endpoints/ratings.api.js';
import { deleteRating, getRatingByTarget, upsertRating } from '../../../src/lib/api/endpoints/ratings.api.js';
import { ApiError } from '../../../src/lib/api/errors.js';
import { tokenStore } from '../../../src/lib/auth/token-store.js';
import { emptyResponse, getRequestHeader, jsonResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

const RATING_ID = '11111111-1111-4111-8111-111111111111';

const showRating: RatingResponse = {
  id: RATING_ID,
  target: { targetType: 'show', tmdbId: 1399 },
  score: 8,
  comment: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const movieRating: RatingResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  target: { targetType: 'movie', tmdbId: 603 },
  score: 6,
  comment: 'Bien mais un peu long.',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('ratings.api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    tokenStore.clear();
  });

  describe('getRatingByTarget', () => {
    it('should call GET /ratings/by-target with targetType and tmdbId as query params (show)', async () => {
      const { callLogFor } = mockFetch({ 'GET /ratings/by-target': jsonResponse(200, showRating) });

      await getRatingByTarget({ targetType: 'show', tmdbId: 1399 });

      const [call] = callLogFor('GET /ratings/by-target');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/ratings/by-target');
      expect(url.searchParams.get('targetType')).toBe('show');
      expect(url.searchParams.get('tmdbId')).toBe('1399');
    });

    it('should call GET /ratings/by-target with targetType and tmdbId as query params (movie)', async () => {
      const { callLogFor } = mockFetch({ 'GET /ratings/by-target': jsonResponse(200, movieRating) });

      await getRatingByTarget({ targetType: 'movie', tmdbId: 603 });

      const [call] = callLogFor('GET /ratings/by-target');
      const url = new URL(call!.url);
      expect(url.searchParams.get('targetType')).toBe('movie');
      expect(url.searchParams.get('tmdbId')).toBe('603');
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'GET /ratings/by-target': jsonResponse(200, showRating) });

      await getRatingByTarget({ targetType: 'show', tmdbId: 1399 });

      const [call] = callLogFor('GET /ratings/by-target');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed RatingResponse when the request succeeds', async () => {
      mockFetch({ 'GET /ratings/by-target': jsonResponse(200, showRating) });

      const result = await getRatingByTarget({ targetType: 'show', tmdbId: 1399 });

      expect(result).toEqual(showRating);
    });

    it('should PROPAGATE the ApiError (not swallow it) when the caller has not rated the target (404 RATING_NOT_FOUND)', async () => {
      mockFetch({
        'GET /ratings/by-target': problemResponse(404, { title: 'Not Found', code: 'RATING_NOT_FOUND' }),
      });

      await expect(getRatingByTarget({ targetType: 'show', tmdbId: 1399 })).rejects.toMatchObject({
        status: 404,
        code: 'RATING_NOT_FOUND',
      });
    });

    it('should throw an ApiError for a non-404 failure (e.g. 503)', async () => {
      mockFetch({ 'GET /ratings/by-target': problemResponse(503, { title: 'Service Unavailable' }) });

      await expect(getRatingByTarget({ targetType: 'movie', tmdbId: 603 })).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('upsertRating', () => {
    it('should call POST /ratings with targetType, tmdbId and score in the body', async () => {
      const { callLogFor } = mockFetch({ 'POST /ratings': jsonResponse(201, showRating) });
      const input: UpsertRatingInput = { targetType: 'show', tmdbId: 1399, score: 8 };

      await upsertRating(input);

      const [call] = callLogFor('POST /ratings');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/ratings');
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ targetType: 'show', tmdbId: 1399, score: 8 });
    });

    it('should NOT include a "comment" key in the body when comment is omitted', async () => {
      const { callLogFor } = mockFetch({ 'POST /ratings': jsonResponse(201, showRating) });

      await upsertRating({ targetType: 'show', tmdbId: 1399, score: 8 });

      const [call] = callLogFor('POST /ratings');
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect('comment' in body).toBe(false);
    });

    it('should include the comment in the body when provided', async () => {
      const { callLogFor } = mockFetch({ 'POST /ratings': jsonResponse(200, movieRating) });

      await upsertRating({ targetType: 'movie', tmdbId: 603, score: 6, comment: 'Bien mais un peu long.' });

      const [call] = callLogFor('POST /ratings');
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ targetType: 'movie', tmdbId: 603, score: 6, comment: 'Bien mais un peu long.' });
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'POST /ratings': jsonResponse(201, showRating) });

      await upsertRating({ targetType: 'show', tmdbId: 1399, score: 8 });

      const [call] = callLogFor('POST /ratings');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed RatingResponse when the request succeeds (201, first rating)', async () => {
      mockFetch({ 'POST /ratings': jsonResponse(201, showRating) });

      const result = await upsertRating({ targetType: 'show', tmdbId: 1399, score: 8 });

      expect(result).toEqual(showRating);
    });

    it('should return the parsed RatingResponse when the server responds with an update (200)', async () => {
      mockFetch({ 'POST /ratings': jsonResponse(200, showRating) });

      const result = await upsertRating({ targetType: 'show', tmdbId: 1399, score: 8 });

      expect(result).toEqual(showRating);
    });

    it('should throw an ApiError when the request fails validation (400)', async () => {
      mockFetch({ 'POST /ratings': problemResponse(400, { title: 'Bad Request', code: 'VALIDATION_ERROR' }) });

      await expect(upsertRating({ targetType: 'show', tmdbId: 1399, score: 8 })).rejects.toBeInstanceOf(ApiError);
    });

    it('should throw an ApiError carrying the MEDIA_NOT_FOUND code when the tmdbId does not resolve (404)', async () => {
      mockFetch({ 'POST /ratings': problemResponse(404, { title: 'Not Found', code: 'MEDIA_NOT_FOUND' }) });

      await expect(upsertRating({ targetType: 'show', tmdbId: 999999, score: 8 })).rejects.toMatchObject({
        code: 'MEDIA_NOT_FOUND',
      });
    });
  });

  describe('deleteRating', () => {
    it('should call DELETE /ratings/:ratingId with the given ratingId in the path', async () => {
      const { callLogFor } = mockFetch({ [`DELETE /ratings/${RATING_ID}`]: emptyResponse(204) });

      await deleteRating(RATING_ID);

      const [call] = callLogFor(`DELETE /ratings/${RATING_ID}`);
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain(`/ratings/${RATING_ID}`);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ [`DELETE /ratings/${RATING_ID}`]: emptyResponse(204) });

      await deleteRating(RATING_ID);

      const [call] = callLogFor(`DELETE /ratings/${RATING_ID}`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should resolve to undefined (void) when the request succeeds with a 204 and no body', async () => {
      mockFetch({ [`DELETE /ratings/${RATING_ID}`]: emptyResponse(204) });

      const result = await deleteRating(RATING_ID);

      expect(result).toBeUndefined();
    });

    it('should throw an ApiError carrying the RATING_NOT_FOUND code when the rating does not exist (404)', async () => {
      mockFetch({
        [`DELETE /ratings/${RATING_ID}`]: problemResponse(404, { title: 'Not Found', code: 'RATING_NOT_FOUND' }),
      });

      await expect(deleteRating(RATING_ID)).rejects.toMatchObject({ code: 'RATING_NOT_FOUND' });
    });

    it('should throw an ApiError when the request fails generically', async () => {
      mockFetch({ [`DELETE /ratings/${RATING_ID}`]: problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(deleteRating(RATING_ID)).rejects.toBeInstanceOf(ApiError);
    });
  });
});

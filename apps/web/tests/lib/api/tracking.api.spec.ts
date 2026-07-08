/**
 * RED phase — T3 (Module C, front, AppShell + Library screen).
 *
 * Production code under test does not exist yet:
 *   - src/lib/api/endpoints/tracking.api.ts (getLibrary)
 *
 * Mocking strategy: mock the network layer directly via `mockFetch` (see
 * tests/helpers/fetch.ts), matching the pattern used for other endpoint
 * modules. Assertions read the recorded call log (`callLogFor`) to inspect
 * the built URL's query string and headers, since `getLibrary` is expected
 * to be a thin wrapper around `apiRequestParsed`/`apiRequest` like
 * src/lib/api/endpoints/auth.api.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrackStatus, type LibraryResponse } from '@bingelog/shared';

import { getLibrary } from '../../../src/lib/api/endpoints/tracking.api.js';
import { ApiError } from '../../../src/lib/api/errors.js';
import { tokenStore } from '../../../src/lib/auth/token-store.js';
import { getRequestHeader, jsonResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

const sampleResponse: LibraryResponse = {
  page: 1,
  pageSize: 20,
  totalItems: 1,
  totalPages: 1,
  items: [
    {
      trackedItemId: '11111111-1111-4111-8111-111111111111',
      mediaType: 'show',
      tmdbId: 42,
      title: 'Example Show',
      posterPath: '/poster.jpg',
      status: TrackStatus.WATCHING,
      progress: { mediaType: 'show', watchedEpisodes: 3, totalEpisodes: 10, percent: 30 },
      updatedAt: new Date().toISOString(),
    },
  ],
};

describe('tracking.api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    tokenStore.clear();
  });

  describe('getLibrary', () => {
    it('should call GET /tracking/library with no query params when called with an empty object', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });

      await getLibrary({});

      const [call] = callLogFor('GET /tracking/library');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/tracking/library');
      expect(url.searchParams.has('status')).toBe(false);
      expect(url.searchParams.has('page')).toBe(false);
      expect(url.searchParams.has('pageSize')).toBe(false);
    });

    it('should pass status, page and pageSize as query params when all are provided', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });

      await getLibrary({ status: TrackStatus.WATCHING, page: 2, pageSize: 50 });

      const [call] = callLogFor('GET /tracking/library');
      const url = new URL(call!.url);
      expect(url.searchParams.get('status')).toBe('WATCHING');
      expect(url.searchParams.get('page')).toBe('2');
      expect(url.searchParams.get('pageSize')).toBe('50');
    });

    it('should omit undefined query params instead of sending empty values', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });

      await getLibrary({ page: 1 });

      const [call] = callLogFor('GET /tracking/library');
      const url = new URL(call!.url);
      expect(url.searchParams.has('status')).toBe(false);
      expect(url.searchParams.get('page')).toBe('1');
      expect(url.searchParams.has('pageSize')).toBe(false);
    });

    it('should return the parsed library response when the request succeeds', async () => {
      mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });

      const result = await getLibrary({});

      expect(result).toEqual(sampleResponse);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });

      await getLibrary({});

      const [call] = callLogFor('GET /tracking/library');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /tracking/library': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(getLibrary({})).rejects.toBeInstanceOf(ApiError);
    });

    it('should throw an ApiError carrying the problem detail code when the server returns one', async () => {
      mockFetch({
        'GET /tracking/library': problemResponse(400, { title: 'Bad Request', code: 'VALIDATION_ERROR' }),
      });

      await expect(getLibrary({ page: -1 })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });
  });
});

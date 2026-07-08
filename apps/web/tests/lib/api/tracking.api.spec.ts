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

import { TrackStatus, type AddTrackedItem, type LibraryResponse, type TrackedItemResponse } from '@bingelog/shared';

import { addTrackedItem, getLibrary } from '../../../src/lib/api/endpoints/tracking.api.js';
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

// --- T4b addition below: addTrackedItem ("Add to my library") ------------

const sampleTrackedItemResponse: TrackedItemResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  mediaType: 'show',
  tmdbId: 1399,
  status: TrackStatus.PLANNED,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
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

  describe('addTrackedItem', () => {
    /**
     * Note on typing: `z.infer<typeof addTrackedItemSchema>` (the shared
     * `AddTrackedItem` type) makes `status` a *required* TS key even though
     * the schema itself uses `.optional().default('PLANNED')` — Zod's
     * `ZodDefault` output type is never `undefined`, so the generated object
     * type never marks that key with `?:` (verified against this repo's
     * installed zod version). Since the "Add to my library" button only
     * ever supplies `{ tmdbId, mediaType }` (no status choice offered to the
     * user — the server applies its own `PLANNED` default), `addTrackedItem`
     * is expected to accept that narrower, status-optional shape rather than
     * the exact `AddTrackedItem` type for its 2-key call sites. The first
     * test below intentionally leaves the input untyped/inferred so it does
     * not fight that constraint either way.
     */
    it('should call POST /tracking/items with only tmdbId and mediaType in the body when status is not provided', async () => {
      const { callLogFor } = mockFetch({ 'POST /tracking/items': jsonResponse(201, sampleTrackedItemResponse) });

      await addTrackedItem({ tmdbId: 1399, mediaType: 'show' });

      const [call] = callLogFor('POST /tracking/items');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/tracking/items');
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ tmdbId: 1399, mediaType: 'show' });
    });

    it('should include status in the body when explicitly provided', async () => {
      const { callLogFor } = mockFetch({ 'POST /tracking/items': jsonResponse(201, sampleTrackedItemResponse) });
      const input: AddTrackedItem = { tmdbId: 1399, mediaType: 'show', status: TrackStatus.WATCHING };

      await addTrackedItem(input);

      const [call] = callLogFor('POST /tracking/items');
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ tmdbId: 1399, mediaType: 'show', status: TrackStatus.WATCHING });
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'POST /tracking/items': jsonResponse(201, sampleTrackedItemResponse) });

      await addTrackedItem({ tmdbId: 1399, mediaType: 'show' });

      const [call] = callLogFor('POST /tracking/items');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed tracked item response when the request succeeds (201)', async () => {
      mockFetch({ 'POST /tracking/items': jsonResponse(201, sampleTrackedItemResponse) });

      const result = await addTrackedItem({ tmdbId: 1399, mediaType: 'show' });

      expect(result).toEqual(sampleTrackedItemResponse);
    });

    it('should return the parsed tracked item response when the server responds idempotently (200)', async () => {
      mockFetch({ 'POST /tracking/items': jsonResponse(200, sampleTrackedItemResponse) });

      const result = await addTrackedItem({ tmdbId: 1399, mediaType: 'show' });

      expect(result).toEqual(sampleTrackedItemResponse);
    });

    it('should throw an ApiError carrying the MEDIA_NOT_FOUND code when the tmdbId does not resolve (404)', async () => {
      mockFetch({
        'POST /tracking/items': problemResponse(404, { title: 'Not Found', code: 'MEDIA_NOT_FOUND' }),
      });

      await expect(addTrackedItem({ tmdbId: 999999, mediaType: 'show' })).rejects.toMatchObject({
        code: 'MEDIA_NOT_FOUND',
      });
    });

    it('should throw an ApiError when the request fails validation (400)', async () => {
      mockFetch({
        'POST /tracking/items': problemResponse(400, { title: 'Bad Request', code: 'VALIDATION_ERROR' }),
      });

      await expect(addTrackedItem({ tmdbId: 1399, mediaType: 'show' })).rejects.toBeInstanceOf(ApiError);
    });
  });
});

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
 *
 * --- T5a addition below: getProgress / getNextEpisode / markEpisodeWatched /
 * markSeasonWatched (progression + marquage). Production code under test
 * does not exist yet either — these four exports are not defined on
 * src/lib/api/endpoints/tracking.api.ts yet. Same `mockFetch` strategy,
 * with route keys built from a fixed sample uuid so the mocked route path
 * matches exactly what the (not-yet-written) implementation is expected to
 * build via template-literal path segments.
 *
 * --- T3a addition below (épic "Fiche série épisodes enrichie"): getShowEpisodesView.
 * Production code under test does not exist yet either — `getShowEpisodesView`
 * is not defined on src/lib/api/endpoints/tracking.api.ts, and
 * `showEpisodesViewResponseSchema` (already exported from `@arcatv/shared`)
 * is not wired to any client function yet. Same `mockFetch` strategy as the
 * rest of this file. Fixtures are built strictly against
 * `showEpisodesViewResponseSchema`'s `.strict()` shape (one regular season +
 * the "specials" season 0), per the shared contract's documented ordering
 * convention (specials sorted last) — see packages/shared/src/contracts/
 * tracking.contract.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  TrackStatus,
  type AddTrackedItem,
  type BulkMarkWatchedResponse,
  type EpisodeWatchResponse,
  type LibraryResponse,
  type NextEpisodeResponse,
  type ProgressResponse,
  type ShowEpisodesViewResponse,
  type StatsResponse,
  type TrackedItemResponse,
  type UpcomingEpisodesResponse,
} from '@arcatv/shared';

import {
  addTrackedItem,
  getLibrary,
  getNextEpisode,
  getProgress,
  getShowEpisodesByTmdb,
  getShowEpisodesView,
  getStats,
  getUpcoming,
  markEpisodeWatched,
  markSeasonWatched,
  markShowWatched,
  unmarkSeasonWatched,
  updateTrackedItemStatus,
} from '../../../src/lib/api/endpoints/tracking.api.js';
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
      // Required field of the shared LibraryItem contract (derived "Terminé"
      // status); mirrors status here since there is nothing to derive.
      effectiveStatus: TrackStatus.WATCHING,
      // Required field of the extended LibraryItem contract (library overhaul
      // v2); neutral default, no test asserts on the rating value.
      rating: null,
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

// --- T5a additions below: progression + marquage (episode/season) --------

const TRACKED_ITEM_ID = '33333333-3333-4333-8333-333333333333';
const EPISODE_ID = '44444444-4444-4444-8444-444444444444';
const NEXT_EPISODE_ID = '55555555-5555-4555-8555-555555555555';

const sampleShowProgress: ProgressResponse = {
  mediaType: 'show',
  watchedEpisodes: 3,
  totalEpisodes: 10,
  percent: 30,
};

const sampleMovieProgress: ProgressResponse = {
  mediaType: 'movie',
  status: TrackStatus.COMPLETED,
};

const sampleNextEpisodeResponse: NextEpisodeResponse = {
  episode: {
    episodeId: NEXT_EPISODE_ID,
    seasonNumber: 2,
    episodeNumber: 4,
    title: 'The Winds of Winter',
    airDate: '2016-06-26',
  },
};

const sampleNoNextEpisodeResponse: NextEpisodeResponse = { episode: null };

const sampleEpisodeWatchResponse: EpisodeWatchResponse = {
  episodeId: EPISODE_ID,
  watchedAt: new Date().toISOString(),
};

const sampleBulkMarkWatchedResponse: BulkMarkWatchedResponse = { markedCount: 8 };

// --- T3a additions below: getShowEpisodesView (fiche série épisodes enrichie) --

/**
 * One regular season (fully watched) followed by the "specials" season 0
 * (partially watched) — exercises `isComplete: true`/`false` and the
 * nullable `title`/`airDate` fields, mirroring the ordering convention
 * documented on `showEpisodesViewResponseSchema` (regular seasons ascending,
 * specials sorted last).
 */
const sampleShowEpisodesView: ShowEpisodesViewResponse = {
  seasons: [
    {
      seasonNumber: 1,
      watchedCount: 2,
      totalCount: 2,
      isComplete: true,
      episodes: [
        {
          episodeId: '66666666-6666-4666-8666-666666666666',
          episodeNumber: 1,
          title: 'Winter Is Coming',
          airDate: '2011-04-17',
          watched: true,
        },
        {
          episodeId: '77777777-7777-4777-8777-777777777777',
          episodeNumber: 2,
          title: 'The Kingsroad',
          airDate: '2011-04-24',
          watched: true,
        },
      ],
    },
    {
      seasonNumber: 0,
      watchedCount: 0,
      totalCount: 1,
      isComplete: false,
      episodes: [
        {
          episodeId: '88888888-8888-4888-8888-888888888888',
          episodeNumber: 1,
          // Nullable fields: TMDB sometimes has no title/air date for a special.
          title: null,
          airDate: null,
          watched: false,
        },
      ],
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

    /**
     * RED phase — UI Library v2, foundation slice (search/filter/sort query
     * params). Production code under test (`buildLibraryQuery` in
     * src/lib/api/endpoints/tracking.api.ts) only reads `status`, `page` and
     * `pageSize` off its input today — `search`, `mediaType`, `ratingMin`,
     * `sort` and `order` are silently dropped, even though the shared
     * `LibraryQuery` contract (packages/shared/src/contracts/tracking.
     * contract.ts) already accepts all five. The five tests below fail today
     * because the built URL never carries these params at all.
     */
    it('should pass search, mediaType, ratingMin, sort and order as query params when all are provided', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });

      await getLibrary({
        search: 'breaking bad',
        mediaType: 'show',
        ratingMin: 7,
        sort: 'rating',
        order: 'asc',
      });

      const [call] = callLogFor('GET /tracking/library');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.searchParams.get('search')).toBe('breaking bad');
      expect(url.searchParams.get('mediaType')).toBe('show');
      expect(url.searchParams.get('ratingMin')).toBe('7');
      expect(url.searchParams.get('sort')).toBe('rating');
      expect(url.searchParams.get('order')).toBe('asc');
    });

    it('should omit search, mediaType, ratingMin, sort and order from the query string when none are provided', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });

      await getLibrary({});

      const [call] = callLogFor('GET /tracking/library');
      const url = new URL(call!.url);
      expect(url.searchParams.has('search')).toBe(false);
      expect(url.searchParams.has('mediaType')).toBe(false);
      expect(url.searchParams.has('ratingMin')).toBe(false);
      // Neither `sort` nor `order` should be serialized literally as the
      // string "undefined" — omitted entirely, letting the server apply its
      // own defaults (updatedAt/desc).
      expect(url.searchParams.has('sort')).toBe(false);
      expect(url.searchParams.has('order')).toBe(false);
      expect(url.toString()).not.toContain('undefined');
    });

    it('should omit ratingMin, mediaType and sort individually when only one of the new params is provided', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });

      await getLibrary({ ratingMin: 9 });

      const [call] = callLogFor('GET /tracking/library');
      const url = new URL(call!.url);
      expect(url.searchParams.get('ratingMin')).toBe('9');
      expect(url.searchParams.has('search')).toBe(false);
      expect(url.searchParams.has('mediaType')).toBe(false);
      expect(url.searchParams.has('sort')).toBe(false);
      expect(url.searchParams.has('order')).toBe(false);
    });

    it('should correctly round-trip a search value containing special characters (spaces, %)', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/library': jsonResponse(200, sampleResponse) });
      const search = '100% Wolf & Friends';

      await getLibrary({ search });

      const [call] = callLogFor('GET /tracking/library');
      expect(call).toBeDefined();
      // Deliberately does NOT assert the raw query string contains a
      // specific literal encoding of `search` (e.g. `encodeURIComponent`'s
      // `%20`-for-space form): `buildUrl` (src/lib/api/client.ts) serializes
      // query params via `URLSearchParams`, whose `application/x-www-form-
      // urlencoded` encoding uses `+` for spaces, not `%20` — an equally
      // correct encoding that a literal-substring assertion would wrongly
      // flag as broken. Decoding the built URL back via `URLSearchParams.get`
      // is the encoding-agnostic way to prove the value survived intact: if
      // `&`, `%` or the spaces had been left raw/unescaped instead of
      // properly percent/plus-encoded, the URL would parse into different
      // (and wrong, truncated at the stray `&`) query keys, and this
      // round-trip would fail.
      const url = new URL(call!.url);
      expect(url.searchParams.get('search')).toBe(search);
    });

    /**
     * Safety net (already GREEN today, not a RED case): `libraryResponseSchema`
     * (packages/shared/src/contracts/tracking.contract.ts) already declares
     * `rating` as `z.number().int().min(1).max(10).nullable()` and
     * `sampleResponse` above already exercises the `null` branch. This test
     * completes that coverage with the `number` branch, pinning that a
     * rated item in the response is parsed by `getLibrary` without throwing
     * a ZodError — regardless of what the RED tests above do to
     * `buildLibraryQuery`.
     */
    it('should parse a response item carrying a numeric rating without throwing (in addition to the null case already covered by sampleResponse)', async () => {
      const ratedResponse: LibraryResponse = {
        ...sampleResponse,
        items: [{ ...sampleResponse.items[0]!, rating: 9 }],
      };
      mockFetch({ 'GET /tracking/library': jsonResponse(200, ratedResponse) });

      const result = await getLibrary({});

      expect(result).toEqual(ratedResponse);
      expect(result.items[0]?.rating).toBe(9);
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

  describe('getProgress', () => {
    it('should call GET /tracking/items/:trackedItemId/progress with the given trackedItemId in the path', async () => {
      const { callLogFor } = mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/progress`]: jsonResponse(200, sampleShowProgress),
      });

      await getProgress(TRACKED_ITEM_ID);

      const [call] = callLogFor(`GET /tracking/items/${TRACKED_ITEM_ID}/progress`);
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain(`/tracking/items/${TRACKED_ITEM_ID}/progress`);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/progress`]: jsonResponse(200, sampleShowProgress),
      });

      await getProgress(TRACKED_ITEM_ID);

      const [call] = callLogFor(`GET /tracking/items/${TRACKED_ITEM_ID}/progress`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed show progress when the tracked item is a show', async () => {
      mockFetch({ [`GET /tracking/items/${TRACKED_ITEM_ID}/progress`]: jsonResponse(200, sampleShowProgress) });

      const result = await getProgress(TRACKED_ITEM_ID);

      expect(result).toEqual(sampleShowProgress);
    });

    it('should return the parsed movie progress (status only, no percent) when the tracked item is a movie', async () => {
      mockFetch({ [`GET /tracking/items/${TRACKED_ITEM_ID}/progress`]: jsonResponse(200, sampleMovieProgress) });

      const result = await getProgress(TRACKED_ITEM_ID);

      expect(result).toEqual(sampleMovieProgress);
    });

    it('should throw an ApiError carrying the code when the tracked item does not exist (404)', async () => {
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/progress`]: problemResponse(404, {
          title: 'Not Found',
          code: 'TRACKED_ITEM_NOT_FOUND',
        }),
      });

      await expect(getProgress(TRACKED_ITEM_ID)).rejects.toMatchObject({ code: 'TRACKED_ITEM_NOT_FOUND' });
    });
  });

  describe('getNextEpisode', () => {
    it('should call GET /tracking/items/:trackedItemId/next-episode with the given trackedItemId in the path', async () => {
      const { callLogFor } = mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/next-episode`]: jsonResponse(200, sampleNextEpisodeResponse),
      });

      await getNextEpisode(TRACKED_ITEM_ID);

      const [call] = callLogFor(`GET /tracking/items/${TRACKED_ITEM_ID}/next-episode`);
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain(`/tracking/items/${TRACKED_ITEM_ID}/next-episode`);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/next-episode`]: jsonResponse(200, sampleNextEpisodeResponse),
      });

      await getNextEpisode(TRACKED_ITEM_ID);

      const [call] = callLogFor(`GET /tracking/items/${TRACKED_ITEM_ID}/next-episode`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return { episode: null } (HTTP 200, never a 404) when there is no next episode to watch', async () => {
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/next-episode`]: jsonResponse(200, sampleNoNextEpisodeResponse),
      });

      const result = await getNextEpisode(TRACKED_ITEM_ID);

      expect(result).toEqual({ episode: null });
    });

    it('should return the parsed next episode summary when one is available', async () => {
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/next-episode`]: jsonResponse(200, sampleNextEpisodeResponse),
      });

      const result = await getNextEpisode(TRACKED_ITEM_ID);

      expect(result).toEqual(sampleNextEpisodeResponse);
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/next-episode`]: problemResponse(400, { title: 'Bad Request' }),
      });

      await expect(getNextEpisode(TRACKED_ITEM_ID)).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('markEpisodeWatched', () => {
    it('should call POST /tracking/episodes/:episodeId/watched with an empty body ({}) when watchedAt is not provided', async () => {
      const { callLogFor } = mockFetch({
        [`POST /tracking/episodes/${EPISODE_ID}/watched`]: jsonResponse(200, sampleEpisodeWatchResponse),
      });

      await markEpisodeWatched(EPISODE_ID);

      const [call] = callLogFor(`POST /tracking/episodes/${EPISODE_ID}/watched`);
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain(`/tracking/episodes/${EPISODE_ID}/watched`);
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({});
      expect(Object.keys(body)).not.toContain('watchedAt');
    });

    it('should include watchedAt in the body when explicitly provided', async () => {
      const { callLogFor } = mockFetch({
        [`POST /tracking/episodes/${EPISODE_ID}/watched`]: jsonResponse(200, sampleEpisodeWatchResponse),
      });
      const watchedAt = '2024-05-01T12:00:00.000Z';

      await markEpisodeWatched(EPISODE_ID, { watchedAt });

      const [call] = callLogFor(`POST /tracking/episodes/${EPISODE_ID}/watched`);
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ watchedAt });
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({
        [`POST /tracking/episodes/${EPISODE_ID}/watched`]: jsonResponse(200, sampleEpisodeWatchResponse),
      });

      await markEpisodeWatched(EPISODE_ID);

      const [call] = callLogFor(`POST /tracking/episodes/${EPISODE_ID}/watched`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed episode watch response when the request succeeds', async () => {
      mockFetch({ [`POST /tracking/episodes/${EPISODE_ID}/watched`]: jsonResponse(200, sampleEpisodeWatchResponse) });

      const result = await markEpisodeWatched(EPISODE_ID);

      expect(result).toEqual(sampleEpisodeWatchResponse);
    });

    it('should throw an ApiError carrying the code when the episode does not exist (404)', async () => {
      mockFetch({
        [`POST /tracking/episodes/${EPISODE_ID}/watched`]: problemResponse(404, {
          title: 'Not Found',
          code: 'EPISODE_NOT_FOUND',
        }),
      });

      await expect(markEpisodeWatched(EPISODE_ID)).rejects.toMatchObject({ code: 'EPISODE_NOT_FOUND' });
    });

    it('should throw an ApiError when watchedAt fails validation (400)', async () => {
      mockFetch({
        [`POST /tracking/episodes/${EPISODE_ID}/watched`]: problemResponse(400, {
          title: 'Bad Request',
          code: 'VALIDATION_ERROR',
        }),
      });

      await expect(
        markEpisodeWatched(EPISODE_ID, { watchedAt: '2999-01-01T00:00:00.000Z' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    });
  });

  describe('unmarkSeasonWatched', () => {
    const seasonNumber = 2;

    it('should DELETE /tracking/items/:trackedItemId/seasons/:seasonNumber/watched and return the parsed count', async () => {
      const { callLogFor } = mockFetch({
        [`DELETE /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`]: jsonResponse(
          200,
          sampleBulkMarkWatchedResponse,
        ),
      });

      const result = await unmarkSeasonWatched(TRACKED_ITEM_ID, seasonNumber);

      const [call] = callLogFor(`DELETE /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`);
      expect(call!.init?.method).toBe('DELETE');
      expect(result).toEqual(sampleBulkMarkWatchedResponse);
    });
  });

  describe('markSeasonWatched', () => {
    const seasonNumber = 2;

    it('should call POST /tracking/items/:trackedItemId/seasons/:seasonNumber/watched with the given ids in the path', async () => {
      const { callLogFor } = mockFetch({
        [`POST /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`]: jsonResponse(
          200,
          sampleBulkMarkWatchedResponse,
        ),
      });

      await markSeasonWatched(TRACKED_ITEM_ID, seasonNumber);

      const [call] = callLogFor(`POST /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`);
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain(`/tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({
        [`POST /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`]: jsonResponse(
          200,
          sampleBulkMarkWatchedResponse,
        ),
      });

      await markSeasonWatched(TRACKED_ITEM_ID, seasonNumber);

      const [call] = callLogFor(`POST /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed markedCount response when the request succeeds', async () => {
      mockFetch({
        [`POST /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`]: jsonResponse(
          200,
          sampleBulkMarkWatchedResponse,
        ),
      });

      const result = await markSeasonWatched(TRACKED_ITEM_ID, seasonNumber);

      expect(result).toEqual(sampleBulkMarkWatchedResponse);
    });

    it('should throw an ApiError carrying the code when the tracked item does not exist (404)', async () => {
      mockFetch({
        [`POST /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`]: problemResponse(404, {
          title: 'Not Found',
          code: 'TRACKED_ITEM_NOT_FOUND',
        }),
      });

      await expect(markSeasonWatched(TRACKED_ITEM_ID, seasonNumber)).rejects.toMatchObject({
        code: 'TRACKED_ITEM_NOT_FOUND',
      });
    });

    it('should throw an ApiError when the season number is invalid (400)', async () => {
      mockFetch({
        [`POST /tracking/items/${TRACKED_ITEM_ID}/seasons/${seasonNumber}/watched`]: problemResponse(400, {
          title: 'Bad Request',
          code: 'VALIDATION_ERROR',
        }),
      });

      await expect(markSeasonWatched(TRACKED_ITEM_ID, seasonNumber)).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('getShowEpisodesView', () => {
    it('should call GET /tracking/items/:trackedItemId/episodes with the given trackedItemId in the path', async () => {
      const { callLogFor } = mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`]: jsonResponse(200, sampleShowEpisodesView),
      });

      await getShowEpisodesView(TRACKED_ITEM_ID);

      const [call] = callLogFor(`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`);
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain(`/tracking/items/${TRACKED_ITEM_ID}/episodes`);
    });

    /**
     * "URL correcte (id encodé)" acceptance point: the built URL carries
     * the exact `trackedItemId` value as its own path segment (round-tripped
     * losslessly through `URL` parsing), the same convention already pinned
     * for getProgress/getNextEpisode/markSeasonWatched above — proving the
     * (not-yet-written) implementation interpolates the raw id via a
     * template literal rather than, say, passing it as a query param or
     * dropping/mangling it.
     */
    it('should build the request URL with the trackedItemId as its own path segment (no query string)', async () => {
      const { callLogFor } = mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`]: jsonResponse(200, sampleShowEpisodesView),
      });

      await getShowEpisodesView(TRACKED_ITEM_ID);

      const [call] = callLogFor(`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`);
      const url = new URL(call!.url);
      expect(url.pathname.split('/')).toContain(TRACKED_ITEM_ID);
      expect(url.search).toBe('');
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`]: jsonResponse(200, sampleShowEpisodesView),
      });

      await getShowEpisodesView(TRACKED_ITEM_ID);

      const [call] = callLogFor(`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed seasons (regular season + specials season 0) when the request succeeds', async () => {
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`]: jsonResponse(200, sampleShowEpisodesView),
      });

      const result = await getShowEpisodesView(TRACKED_ITEM_ID);

      expect(result).toEqual(sampleShowEpisodesView);
      expect(result.seasons).toHaveLength(2);
      expect(result.seasons[0]).toMatchObject({ seasonNumber: 1, isComplete: true });
      expect(result.seasons[1]).toMatchObject({ seasonNumber: 0, isComplete: false });
    });

    it('should return { seasons: [] } for a movie tracked item without throwing', async () => {
      const emptyResponse: ShowEpisodesViewResponse = { seasons: [] };
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`]: jsonResponse(200, emptyResponse),
      });

      const result = await getShowEpisodesView(TRACKED_ITEM_ID);

      expect(result).toEqual({ seasons: [] });
    });

    it('should throw an ApiError carrying the code when the tracked item does not exist (404)', async () => {
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`]: problemResponse(404, {
          title: 'Not Found',
          code: 'TRACKED_ITEM_NOT_FOUND',
        }),
      });

      await expect(getShowEpisodesView(TRACKED_ITEM_ID)).rejects.toMatchObject({ code: 'TRACKED_ITEM_NOT_FOUND' });
      await expect(getShowEpisodesView(TRACKED_ITEM_ID)).rejects.toBeInstanceOf(ApiError);
    });

    it('should reject with a ZodError (not silently return malformed data) when the response violates showEpisodesViewResponseSchema', async () => {
      // `episodeNumber` as a string instead of a number: schema-invalid,
      // so `apiRequestParsed` must throw during parsing rather than let it
      // through — proves getShowEpisodesView actually validates via
      // showEpisodesViewResponseSchema instead of returning raw JSON.
      const malformedBody = {
        seasons: [
          {
            seasonNumber: 1,
            watchedCount: 0,
            totalCount: 1,
            isComplete: false,
            episodes: [
              {
                episodeId: '66666666-6666-4666-8666-666666666666',
                episodeNumber: 'one',
                title: 'Winter Is Coming',
                airDate: '2011-04-17',
                watched: false,
              },
            ],
          },
        ],
      };
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`]: jsonResponse(200, malformedBody),
      });

      await expect(getShowEpisodesView(TRACKED_ITEM_ID)).rejects.toThrow();
    });

    it('should reject when the response is missing the required seasons field entirely', async () => {
      mockFetch({
        [`GET /tracking/items/${TRACKED_ITEM_ID}/episodes`]: jsonResponse(200, {}),
      });

      await expect(getShowEpisodesView(TRACKED_ITEM_ID)).rejects.toThrow();
    });
  });

  // --- E6 tranche 2 addition below: getStats (page Statistiques) -----------
  //
  // Production code under test does not exist yet: `getStats` is not defined
  // on src/lib/api/endpoints/tracking.api.ts, even though
  // `statsResponseSchema`/`StatsResponse` are already exported from
  // `@arcatv/shared` (packages/shared/src/contracts/tracking.contract.ts —
  // GET /api/v1/tracking/stats, E6 tranche 1 backend). Same `mockFetch`
  // strategy as the rest of this file.

  describe('getShowEpisodesByTmdb', () => {
    it('should GET /tracking/shows/:tmdbId/episodes and return the parsed view', async () => {
      const { callLogFor } = mockFetch({
        'GET /tracking/shows/1399/episodes': jsonResponse(200, sampleShowEpisodesView),
      });

      const result = await getShowEpisodesByTmdb(1399);

      const [call] = callLogFor('GET /tracking/shows/1399/episodes');
      expect(new URL(call!.url).pathname).toContain('/tracking/shows/1399/episodes');
      expect(result).toEqual(sampleShowEpisodesView);
    });
  });

  describe('updateTrackedItemStatus', () => {
    const trackedItemId = '99999999-9999-4999-8999-999999999999';
    const response: TrackedItemResponse = {
      id: trackedItemId,
      mediaType: 'movie',
      tmdbId: 603,
      status: TrackStatus.COMPLETED,
      createdAt: '2026-07-06T12:00:00.000Z',
      updatedAt: '2026-07-06T12:00:00.000Z',
    };

    it('should PATCH the status endpoint with the status body', async () => {
      const { callLogFor } = mockFetch({
        [`PATCH /tracking/items/${trackedItemId}/status`]: jsonResponse(200, response),
      });

      const result = await updateTrackedItemStatus(trackedItemId, TrackStatus.COMPLETED);

      const [call] = callLogFor(`PATCH /tracking/items/${trackedItemId}/status`);
      expect(call!.init?.method).toBe('PATCH');
      expect(JSON.parse(call!.init?.body as string)).toEqual({ status: 'COMPLETED' });
      expect(result).toEqual(response);
    });
  });

  describe('markShowWatched', () => {
    const trackedItemId = '88888888-8888-4888-8888-888888888888';

    it('should POST the whole-show watched endpoint and return the parsed count', async () => {
      const body: BulkMarkWatchedResponse = { markedCount: 7 };
      const { callLogFor } = mockFetch({
        [`POST /tracking/items/${trackedItemId}/watched`]: jsonResponse(200, body),
      });

      const result = await markShowWatched(trackedItemId);

      const [call] = callLogFor(`POST /tracking/items/${trackedItemId}/watched`);
      expect(call!.init?.method).toBe('POST');
      expect(result).toEqual(body);
    });
  });

  describe('getStats', () => {
    const sampleStats: StatsResponse = {
      watchedEpisodeCount: 120,
      watchedShowCount: 8,
      watchedMovieCount: 15,
      episodesRuntimeMinutes: 5400,
      moviesRuntimeMinutes: 1800,
      totalRuntimeMinutes: 7200,
    };

    it('should call GET /tracking/stats with no arguments', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/stats': jsonResponse(200, sampleStats) });

      await getStats();

      const [call] = callLogFor('GET /tracking/stats');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/tracking/stats');
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'GET /tracking/stats': jsonResponse(200, sampleStats) });

      await getStats();

      const [call] = callLogFor('GET /tracking/stats');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed stats response when the request succeeds', async () => {
      mockFetch({ 'GET /tracking/stats': jsonResponse(200, sampleStats) });

      const result = await getStats();

      expect(result).toEqual(sampleStats);
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /tracking/stats': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(getStats()).rejects.toBeInstanceOf(ApiError);
    });

    /**
     * "Réponse invalide → ZodError" acceptance point: `getStats` is expected
     * to parse the response through `statsResponseSchema` via
     * `apiRequestParsed` (like every other client function in this file), so
     * a schema-violating body must reject with a `ZodError` — never silently
     * return malformed/negative data.
     */
    it('should reject with a ZodError (not silently return malformed data) when a count field is negative', async () => {
      const malformedBody = { ...sampleStats, watchedEpisodeCount: -1 };
      mockFetch({ 'GET /tracking/stats': jsonResponse(200, malformedBody) });

      await expect(getStats()).rejects.toMatchObject({ name: 'ZodError', issues: expect.any(Array) as unknown });
    });

    it('should reject with a ZodError when a required field is missing entirely', async () => {
      const incompleteBody: Record<string, unknown> = { ...sampleStats };
      delete incompleteBody['totalRuntimeMinutes'];
      mockFetch({ 'GET /tracking/stats': jsonResponse(200, incompleteBody) });

      await expect(getStats()).rejects.toMatchObject({ name: 'ZodError', issues: expect.any(Array) as unknown });
    });

    it('should reject with a ZodError when the response carries an unexpected extra field (.strict())', async () => {
      const malformedBody = { ...sampleStats, unexpectedField: 'nope' };
      mockFetch({ 'GET /tracking/stats': jsonResponse(200, malformedBody) });

      await expect(getStats()).rejects.toMatchObject({ name: 'ZodError', issues: expect.any(Array) as unknown });
    });
  });

  // --- E4 addition below: getUpcoming (Calendrier « À venir ») -------------

  describe('getUpcoming', () => {
    const sampleUpcoming: UpcomingEpisodesResponse = {
      episodes: [
        {
          showTmdbId: 1399,
          showTitle: 'Game of Thrones',
          posterPath: '/poster.jpg',
          episodeId: '11111111-1111-4111-8111-111111111111',
          seasonNumber: 8,
          episodeNumber: 3,
          title: 'The Long Night',
          airDate: '2026-08-01',
        },
      ],
    };

    it('should call GET /tracking/upcoming', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/upcoming': jsonResponse(200, sampleUpcoming) });

      await getUpcoming();

      const [call] = callLogFor('GET /tracking/upcoming');
      expect(call).toBeDefined();
      const url = new URL(call!.url);
      expect(url.pathname).toContain('/tracking/upcoming');
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-456');
      const { callLogFor } = mockFetch({ 'GET /tracking/upcoming': jsonResponse(200, sampleUpcoming) });

      await getUpcoming();

      const [call] = callLogFor('GET /tracking/upcoming');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-456');
    });

    it('should forward a limit as a query parameter when provided', async () => {
      const { callLogFor } = mockFetch({ 'GET /tracking/upcoming': jsonResponse(200, sampleUpcoming) });

      await getUpcoming(10);

      const [call] = callLogFor('GET /tracking/upcoming');
      const url = new URL(call!.url);
      expect(url.searchParams.get('limit')).toBe('10');
    });

    it('should return the parsed upcoming response when the request succeeds', async () => {
      mockFetch({ 'GET /tracking/upcoming': jsonResponse(200, sampleUpcoming) });

      const result = await getUpcoming();

      expect(result).toEqual(sampleUpcoming);
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /tracking/upcoming': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(getUpcoming()).rejects.toBeInstanceOf(ApiError);
    });

    it('should reject with a ZodError when an episode carries a null airDate (contract violation)', async () => {
      const malformedBody = {
        episodes: [{ ...sampleUpcoming.episodes[0], airDate: null }],
      };
      mockFetch({ 'GET /tracking/upcoming': jsonResponse(200, malformedBody) });

      await expect(getUpcoming()).rejects.toMatchObject({ name: 'ZodError', issues: expect.any(Array) as unknown });
    });

    it('should reject with a ZodError when the response carries an unexpected extra field (.strict())', async () => {
      const malformedBody = { ...sampleUpcoming, total: 1 };
      mockFetch({ 'GET /tracking/upcoming': jsonResponse(200, malformedBody) });

      await expect(getUpcoming()).rejects.toMatchObject({ name: 'ZodError', issues: expect.any(Array) as unknown });
    });
  });
});

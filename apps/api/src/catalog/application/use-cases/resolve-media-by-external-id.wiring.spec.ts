import { describe, expect, it, jest } from '@jest/globals';

import { CatalogMatchCacheAdapter } from '../../infrastructure/catalog-match-cache.adapter.js';
import type { PrismaCatalogCacheRepository } from '../../infrastructure/prisma-catalog-cache.repository.js';
import { TmdbHttpClient, type TmdbFetchFn } from '../../infrastructure/tmdb-http-client.js';
import { ResolveMediaByExternalIdUseCase } from './resolve-media-by-external-id.use-case.js';

/**
 * WIRING / thin-integration test. Deliberately does NOT hand-roll a plain
 * "provider" mock the way resolve-media-by-external-id.use-case.spec.ts's
 * pure unit test does — that style of mock previously hid a real bug (a
 * flat `{ tmdbId, title }` shape is not what the real `TmdbHttpClient`
 * produces for a SHOW; see bug B1).
 *
 * Here the REAL `TmdbHttpClient` (network mocked only at the `fetchFn`
 * boundary, exactly like tmdb-http-client.spec.ts's own convention) and the
 * REAL `CatalogMatchCacheAdapter` (only its Prisma repository dependency is
 * mocked — the adapter has no DB logic of its own, so no testcontainers are
 * needed here) are wired into the REAL `ResolveMediaByExternalIdUseCase`.
 * Only the two true I/O edges of the whole chain — the network and the
 * database — are test doubles. Any mismatch between what the client
 * actually returns and what the use-case/adapter actually read is exercised
 * for real, so a bug like B1 can never again be masked by an unfaithful
 * mock of the provider port.
 *
 * NOTE FOR THE GREEN-PHASE DEVELOPER: the `matched` assertions below now also
 * require `mediaType` on the result — see the longer NOTE at the top of
 * `resolve-media-by-external-id.use-case.spec.ts` for the full list of
 * production points to touch (`match-result.ts`'s `MatchedResult`,
 * `resolve-media-by-external-id.use-case.ts`'s two `execute()` branches).
 */

const API_BASE_URL = 'https://api.themoviedb.org/3';
const API_KEY = 'test-tmdb-api-key';

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  };
}

const TMDB_FIND_TV_RESPONSE = { tv_results: [{ id: 1399 }], movie_results: [] };
const TMDB_FIND_MOVIE_RESPONSE = { tv_results: [], movie_results: [{ id: 438631 }] };

const TMDB_SHOW_RESPONSE = {
  id: 1399,
  name: 'Game of Thrones',
  original_name: 'Game of Thrones',
  overview: 'Nine noble families fight for control.',
  poster_path: '/poster.jpg',
  first_air_date: '2011-04-17',
  external_ids: { tvdb_id: 121361, imdb_id: 'tt0944947' },
  seasons: [],
};

const TMDB_MOVIE_RESPONSE = {
  id: 438631,
  imdb_id: 'tt1160419',
  title: 'Dune',
  original_title: 'Dune',
  overview: 'Paul Atreides...',
  poster_path: '/poster.jpg',
  release_date: '2021-09-15',
  runtime: 155,
};

function buildRealTmdbProvider(fetchFn: jest.Mock<TmdbFetchFn>) {
  return new TmdbHttpClient({
    apiBaseUrl: API_BASE_URL,
    apiKey: API_KEY,
    fetchFn,
    sleepFn: () => Promise.resolve(undefined),
    maxRetries: 1,
    requestTimeoutMs: 8000,
    concurrencyLimit: 4,
  });
}

function buildRealCacheAdapter() {
  const repository = {
    findShowByTvdbId: jest.fn(() => Promise.resolve(null)),
    findShowByImdbId: jest.fn(() => Promise.resolve(null)),
    findMovieByImdbId: jest.fn(() => Promise.resolve(null)),
    upsertShow: jest.fn((input: { tmdbId: number; title: string }) =>
      Promise.resolve({
        id: 'entity-show-1',
        tmdbId: input.tmdbId,
        tvdbId: null,
        imdbId: null,
        title: input.title,
        metadataSyncedAt: new Date(),
      }),
    ),
    upsertMovie: jest.fn((input: { tmdbId: number; title: string }) =>
      Promise.resolve({ id: 'entity-movie-1', tmdbId: input.tmdbId, imdbId: null, title: input.title }),
    ),
  } as unknown as PrismaCatalogCacheRepository;

  return { adapter: new CatalogMatchCacheAdapter(repository), repository };
}

describe('ResolveMediaByExternalIdUseCase — wired through the REAL TmdbHttpClient + REAL CatalogMatchCacheAdapter', () => {
  describe('B1 — SHOW resolved by external id', () => {
    it('should resolve matched with the tmdbId nested under data.show, and cache the show under its real title (not "Unknown title")', async () => {
      /**
       * NOTE FOR GREEN-PHASE DEVELOPER (bug B1):
       * TmdbHttpClient.findByExternalId returns, for a SHOW,
       * `{ mediaType: 'SHOW', data: { show: {...ShowFiche}, seasons: [...] } }`
       * — NOT a flat `{ tmdbId, title, ... }`. Two fixes are required:
       *   1. resolve-media-by-external-id.use-case.ts's private
       *      `extractTmdbId(data)` must branch on mediaType (read
       *      `data.show.tmdbId` for SHOW, `data.tmdbId` for MOVIE) instead
       *      of always reading `data.tmdbId` at the top level.
       *   2. catalog-match-cache.adapter.ts's `extractTitle(data)` has the
       *      exact same bug — read `data.show.title` for SHOW vs
       *      `data.title` for MOVIE, instead of silently defaulting to the
       *      literal string 'Unknown title'.
       * Until both are fixed, this test fails: the use-case throws a plain
       * `Error('TMDB provider payload is missing a numeric tmdbId.')`
       * (uncaught — not a MediaNotFoundError/AmbiguousMatchError/
       * TmdbUnavailableError, so `toProviderFailureResult` rethrows it), so
       * `execute()` rejects instead of resolving `{ status: 'matched', ... }`.
       */
      const fetchFn = jest.fn<TmdbFetchFn>((url: string) => {
        if (url.includes('/find/')) {
          return Promise.resolve(jsonResponse(200, TMDB_FIND_TV_RESPONSE));
        }
        return Promise.resolve(jsonResponse(200, TMDB_SHOW_RESPONSE));
      });
      const tmdbProvider = buildRealTmdbProvider(fetchFn);
      const { adapter, repository } = buildRealCacheAdapter();
      const useCase = new ResolveMediaByExternalIdUseCase({ cacheRepository: adapter, tmdbProvider });

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(result).toEqual({
        status: 'matched',
        tmdbId: 1399,
        entityId: 'entity-show-1',
        mediaType: 'SHOW',
      });
      expect(repository.upsertShow).toHaveBeenCalledWith(
        expect.objectContaining({ tmdbId: 1399, title: 'Game of Thrones' }),
      );
    });
  });

  describe('MOVIE resolved by external id (flat shape — already correct today, kept as a contrast/control case)', () => {
    it('should resolve matched with the tmdbId and cache the movie under its real title', async () => {
      const fetchFn = jest.fn<TmdbFetchFn>((url: string) => {
        if (url.includes('/find/')) {
          return Promise.resolve(jsonResponse(200, TMDB_FIND_MOVIE_RESPONSE));
        }
        return Promise.resolve(jsonResponse(200, TMDB_MOVIE_RESPONSE));
      });
      const tmdbProvider = buildRealTmdbProvider(fetchFn);
      const { adapter, repository } = buildRealCacheAdapter();
      const useCase = new ResolveMediaByExternalIdUseCase({ cacheRepository: adapter, tmdbProvider });

      const result = await useCase.execute({ imdbId: 'tt1160419' });

      expect(result).toEqual({
        status: 'matched',
        tmdbId: 438631,
        entityId: 'entity-movie-1',
        mediaType: 'MOVIE',
      });
      expect(repository.upsertMovie).toHaveBeenCalledWith(
        expect.objectContaining({ tmdbId: 438631, title: 'Dune' }),
      );
    });
  });

  describe('M1 — provider-level network error surfaces as a retryable provider_error, never as a raw exception', () => {
    it('should resolve provider_error(retryable=true) when the underlying network call fails with a generic (non-abort) error', async () => {
      /**
       * NOTE FOR GREEN-PHASE DEVELOPER (bug M1):
       * tmdb-http-client.ts's `attemptFetch` currently rethrows ANY
       * non-AbortError exception (DNS failure, ECONNREFUSED, TLS handshake
       * failure, socket reset...) unchanged — never retried, never
       * converted to a `TmdbUnavailableError`. See the dedicated RED tests
       * in tmdb-http-client.spec.ts ("network error (non-abort)...") for
       * the client-level fix description. This test proves the consequence
       * one layer up: until the client is fixed, this use-case call
       * rejects with the raw `TypeError('fetch failed')` instead of
       * resolving a `MatchResult` — the M1 import pipeline would crash on
       * a micro network outage instead of recording a retryable failure.
       */
      const fetchFn = jest.fn<TmdbFetchFn>(() => Promise.reject(new TypeError('fetch failed')));
      const tmdbProvider = buildRealTmdbProvider(fetchFn);
      const { adapter } = buildRealCacheAdapter();
      const useCase = new ResolveMediaByExternalIdUseCase({ cacheRepository: adapter, tmdbProvider });

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(result).toEqual({ status: 'provider_error', retryable: true });
    });
  });
});

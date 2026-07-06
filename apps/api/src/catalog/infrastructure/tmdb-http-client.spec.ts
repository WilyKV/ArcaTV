import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { MediaNotFoundError, TmdbUnavailableError } from '../domain/errors.js';
import { TmdbHttpClient, type TmdbFetchFn, type TmdbFetchResponse } from './tmdb-http-client.js';

type SleepFn = (ms: number) => Promise<void>;

/**
 * Infrastructure test: the ONLY thing mocked is `fetch` (native, injected —
 * InitialPrompt.md §6 "client TMDB"). No real network call ever happens.
 * Documents the expected contract for the (not-yet-written) production code:
 *
 *   interface TmdbHttpClientConfig {
 *     apiBaseUrl: string;             // TMDB_API_BASE_URL, e.g. 'https://api.themoviedb.org/3'
 *     apiKey: string;                 // TMDB_API_KEY
 *     fetchFn?: typeof fetch;         // injected for testing; defaults to globalThis.fetch
 *     sleepFn?: (ms: number) => Promise<void>; // injected for testing retry/backoff delays
 *     maxRetries?: number;            // default e.g. 3 — applies to 429/5xx only, never to 404
 *     requestTimeoutMs?: number;      // default e.g. 8000
 *     concurrencyLimit?: number;      // default e.g. 4 — caps in-flight requests
 *   }
 *
 *   class TmdbHttpClient {
 *     constructor(config: TmdbHttpClientConfig);
 *
 *     // Resolves with normalized MatchCandidate[]-shaped hits, or *throws*
 *     // TmdbUnavailableError on provider failure. Never throws
 *     // MediaNotFoundError — an empty array IS the "nothing found" signal
 *     // for a search endpoint.
 *     searchByTitle(query: {
 *       title: string; year: number | null; mediaType: 'SHOW' | 'MOVIE';
 *     }): Promise<Array<{
 *       tmdbId: number; title: string; originalTitle: string | null;
 *       year: number | null; posterPath: string | null; mediaType: 'SHOW' | 'MOVIE';
 *     }>>;
 *
 *     // Resolves with the show + its seasons/episodes, or *throws*
 *     // MediaNotFoundError (404) | TmdbUnavailableError (timeout, 429
 *     // exhausted, 5xx exhausted).
 *     getShowDetails(tmdbId: number): Promise<{
 *       show: { tmdbId: number; tvdbId: number | null; imdbId: string | null; title: string;
 *         originalTitle: string | null; overview: string | null; posterPath: string | null;
 *         firstAirDate: string | null };
 *       seasons: Array<{
 *         season: { tmdbId: number | null; seasonNumber: number; title: string | null;
 *           overview: string | null; posterPath: string | null; airDate: string | null };
 *         episodes: Array<{ tmdbId: number | null; episodeNumber: number; title: string | null;
 *           overview: string | null; airDate: string | null; runtimeMinutes: number | null }>;
 *       }>;
 *     }>;
 *
 *     getMovieDetails(tmdbId: number): Promise<{
 *       tmdbId: number; imdbId: string | null; title: string; originalTitle: string | null;
 *       overview: string | null; posterPath: string | null; releaseDate: string | null;
 *       runtimeMinutes: number | null;
 *     }>;
 *   }
 */

const API_BASE_URL = 'https://api.themoviedb.org/3';
const API_KEY = 'test-tmdb-api-key';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.resolve(body),
  };
}

const TMDB_SHOW_RESPONSE = {
  id: 1399,
  name: 'Game of Thrones',
  original_name: 'Game of Thrones',
  overview: 'Nine noble families fight for control.',
  poster_path: '/poster.jpg',
  first_air_date: '2011-04-17',
  external_ids: { tvdb_id: 121361, imdb_id: 'tt0944947' },
  seasons: [{ season_number: 1, name: 'Season 1', overview: null, poster_path: null, air_date: '2011-04-17' }],
};

const TMDB_SEASON_RESPONSE = {
  season_number: 1,
  name: 'Season 1',
  overview: null,
  poster_path: null,
  air_date: '2011-04-17',
  episodes: [
    { episode_number: 1, name: 'Winter Is Coming', overview: null, air_date: '2011-04-17', runtime: 62 },
  ],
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

const TMDB_SEARCH_RESPONSE = {
  results: [
    {
      id: 1399,
      name: 'Game of Thrones',
      original_name: 'Game of Thrones',
      poster_path: '/poster.jpg',
      first_air_date: '2011-04-17',
    },
  ],
};

function buildClient(overrides: Partial<{
  fetchFn: jest.Mock<TmdbFetchFn>;
  sleepFn: jest.Mock<SleepFn>;
  maxRetries: number;
  requestTimeoutMs: number;
  concurrencyLimit: number;
}> = {}) {
  const fetchFn = overrides.fetchFn ?? jest.fn<TmdbFetchFn>();
  const sleepFn = overrides.sleepFn ?? jest.fn<SleepFn>(() => Promise.resolve(undefined));

  const client = new TmdbHttpClient({
    apiBaseUrl: API_BASE_URL,
    apiKey: API_KEY,
    fetchFn,
    sleepFn,
    maxRetries: overrides.maxRetries ?? 3,
    requestTimeoutMs: overrides.requestTimeoutMs ?? 8000,
    concurrencyLimit: overrides.concurrencyLimit ?? 4,
  });

  return { client, fetchFn, sleepFn };
}

afterEach(() => {
  jest.useRealTimers();
});

describe('TmdbHttpClient', () => {
  describe('successful mapping (TMDB → DTO)', () => {
    it('should map a movie details response to the movieFiche shape (snake_case → camelCase)', async () => {
      const { client, fetchFn } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(200, TMDB_MOVIE_RESPONSE))),
      });

      const movie = await client.getMovieDetails(438631);

      expect(movie).toEqual({
        tmdbId: 438631,
        imdbId: 'tt1160419',
        title: 'Dune',
        originalTitle: 'Dune',
        overview: 'Paul Atreides...',
        posterPath: '/poster.jpg',
        releaseDate: '2021-09-15',
        runtimeMinutes: 155,
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('should map a show details response, including nested season/episode fiches', async () => {
      const fetchFn = jest.fn<TmdbFetchFn>((url: string) => {
        if (url.includes('/season/')) {
          return Promise.resolve(jsonResponse(200, TMDB_SEASON_RESPONSE));
        }
        return Promise.resolve(jsonResponse(200, TMDB_SHOW_RESPONSE));
      });
      const { client } = buildClient({ fetchFn });

      const result = await client.getShowDetails(1399);

      expect(result.show).toEqual({
        tmdbId: 1399,
        tvdbId: 121361,
        imdbId: 'tt0944947',
        title: 'Game of Thrones',
        originalTitle: 'Game of Thrones',
        overview: 'Nine noble families fight for control.',
        posterPath: '/poster.jpg',
        firstAirDate: '2011-04-17',
      });
      expect(result.seasons).toHaveLength(1);
      expect(result.seasons[0]?.season.seasonNumber).toBe(1);
      expect(result.seasons[0]?.episodes).toEqual([
        {
          tmdbId: null,
          episodeNumber: 1,
          title: 'Winter Is Coming',
          overview: null,
          airDate: '2011-04-17',
          runtimeMinutes: 62,
        },
      ]);
    });

    it('should map a search response to normalized MatchCandidate-shaped hits', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(200, TMDB_SEARCH_RESPONSE))),
      });

      const hits = await client.searchByTitle({ title: 'Game of Thrones', year: 2011, mediaType: 'SHOW' });

      expect(hits).toEqual([
        {
          tmdbId: 1399,
          title: 'Game of Thrones',
          originalTitle: 'Game of Thrones',
          year: 2011,
          posterPath: '/poster.jpg',
          mediaType: 'SHOW',
        },
      ]);
    });

    it('should return an empty array (not throw) when a search yields no results', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(200, { results: [] }))),
      });

      await expect(
        client.searchByTitle({ title: 'Nonexistent Xyz', year: null, mediaType: 'MOVIE' }),
      ).resolves.toEqual([]);
    });
  });

  describe('404 → not found, never retried', () => {
    it('should throw MediaNotFoundError for a 404 on show details', async () => {
      const { client, fetchFn } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(404, { status_message: 'not found' }))),
      });

      await expect(client.getShowDetails(99999999)).rejects.toBeInstanceOf(MediaNotFoundError);
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('should throw MediaNotFoundError for a 404 on movie details', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(404, { status_message: 'not found' }))),
      });

      await expect(client.getMovieDetails(99999999)).rejects.toBeInstanceOf(MediaNotFoundError);
    });
  });

  describe('429 → retry with backoff honoring Retry-After, then success', () => {
    it('should retry after the Retry-After delay and resolve once TMDB accepts the retried request', async () => {
      const fetchFn = jest
        .fn<TmdbFetchFn>()
        .mockResolvedValueOnce(jsonResponse(429, { status_message: 'rate limited' }, { 'retry-after': '1' }))
        .mockResolvedValueOnce(jsonResponse(200, TMDB_MOVIE_RESPONSE));
      const sleepFn = jest.fn<SleepFn>(() => Promise.resolve(undefined));
      const { client } = buildClient({ fetchFn, sleepFn });

      const movie = await client.getMovieDetails(438631);

      expect(movie.tmdbId).toBe(438631);
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(sleepFn).toHaveBeenCalledWith(1000);
    });
  });

  describe('5xx → retries exhausted → TmdbUnavailableError(retryable=true)', () => {
    it('should retry up to maxRetries times and then throw a retryable TmdbUnavailableError', async () => {
      const fetchFn = jest.fn<TmdbFetchFn>(() =>
        Promise.resolve(jsonResponse(503, { status_message: 'service unavailable' })),
      );
      const sleepFn = jest.fn<SleepFn>(() => Promise.resolve(undefined));
      const { client } = buildClient({ fetchFn, sleepFn, maxRetries: 2 });

      const error = await client.getMovieDetails(438631).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(TmdbUnavailableError);
      expect((error as TmdbUnavailableError).retryable).toBe(true);
      // 1 initial attempt + 2 retries = 3 calls.
      expect(fetchFn).toHaveBeenCalledTimes(3);
    });
  });

  describe('timeout → provider_error retryable', () => {
    it('should abort the in-flight request once requestTimeoutMs elapses and throw a retryable TmdbUnavailableError', async () => {
      jest.useFakeTimers();
      const fetchFn = jest.fn<TmdbFetchFn>(
        (_url: string, options?: { signal?: AbortSignal }) =>
          new Promise<TmdbFetchResponse>((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted.', 'AbortError'));
            });
          }),
      );
      const { client } = buildClient({ fetchFn, requestTimeoutMs: 5000, maxRetries: 0 });

      const pending = client.getMovieDetails(438631).catch((caught: unknown) => caught);
      await jest.advanceTimersByTimeAsync(5000);
      const error = await pending;

      expect(error).toBeInstanceOf(TmdbUnavailableError);
      expect((error as TmdbUnavailableError).retryable).toBe(true);
    });
  });

  describe('URL construction from configured apiBaseUrl (anti-SSRF guard)', () => {
    it('should only ever call the configured apiBaseUrl host, never a host derived from input', async () => {
      const { client, fetchFn } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(200, TMDB_MOVIE_RESPONSE))),
      });

      await client.getMovieDetails(438631);

      const calledUrl = fetchFn.mock.calls[0]?.[0] as string;
      expect(calledUrl.startsWith(API_BASE_URL)).toBe(true);
    });

    it('should URL-encode a search query so it cannot break out of the query string', async () => {
      const { client, fetchFn } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(200, { results: [] }))),
      });

      await client.searchByTitle({ title: 'Dune?foo=bar&evil=1', year: null, mediaType: 'MOVIE' });

      const calledUrl = fetchFn.mock.calls[0]?.[0] as string;
      expect(calledUrl.startsWith(API_BASE_URL)).toBe(true);
      expect(calledUrl).not.toContain('Dune?foo=bar&evil=1');
    });
  });

  describe('input validation before any network call', () => {
    it('should reject a non-positive tmdbId without calling fetch', async () => {
      const { client, fetchFn } = buildClient();

      await expect(client.getShowDetails(-1)).rejects.toThrow();
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('should reject a non-integer tmdbId without calling fetch', async () => {
      const { client, fetchFn } = buildClient();

      await expect(client.getMovieDetails(1.5)).rejects.toThrow();
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('should reject an empty search title without calling fetch', async () => {
      const { client, fetchFn } = buildClient();

      await expect(
        client.searchByTitle({ title: '', year: null, mediaType: 'SHOW' }),
      ).rejects.toThrow();
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('should reject a search title longer than the bounded maximum without calling fetch', async () => {
      const { client, fetchFn } = buildClient();
      const tooLong = 'x'.repeat(500);

      await expect(
        client.searchByTitle({ title: tooLong, year: null, mediaType: 'SHOW' }),
      ).rejects.toThrow();
      expect(fetchFn).not.toHaveBeenCalled();
    });
  });

  describe('network error (non-abort: DNS/ECONNREFUSED/TLS/socket-reset...) → retried then TmdbUnavailableError(retryable=true)', () => {
    /**
     * NOTE FOR GREEN-PHASE DEVELOPER (bug M1):
     * `attemptFetch` currently only special-cases AbortError (`isAbortError`)
     * — any OTHER exception thrown by `this.fetchFn(...)` (a generic
     * `TypeError('fetch failed')`, `Error('ECONNREFUSED')`, a TLS failure,
     * a socket reset...) is rethrown completely unchanged via the bare
     * `throw error;` in `attemptFetch`'s catch block. That exception then
     * propagates straight out of `requestJson`'s loop — it is NEVER
     * retried and NEVER converted to a `TmdbUnavailableError`, contradicting
     * `CatalogErrorCode.TMDB_UNAVAILABLE`'s own doc comment in
     * packages/shared/src/enums/catalog-error-code.enum.ts ("network error,
     * timeout, 5xx, rate-limit exhaustion" all map to TMDB_UNAVAILABLE).
     * Fix: in `attemptFetch`, treat a non-abort network error the same way
     * timeouts already are — return a `{ kind: 'network-error' }` (or
     * similar) outcome that `requestJson` retries up to `maxRetries` with
     * backoff, then converts to `TmdbUnavailableError(true)` on the last
     * attempt — mirroring the existing `{ kind: 'timeout' }` handling.
     * Until fixed, these tests fail: `fetchFn` is called exactly once (no
     * retry) and the raw `TypeError`/`Error` propagates to the caller.
     */
    it('should retry up to maxRetries times before giving up, exactly like a 5xx', async () => {
      const fetchFn = jest.fn<TmdbFetchFn>(() => Promise.reject(new TypeError('fetch failed')));
      const sleepFn = jest.fn<SleepFn>(() => Promise.resolve(undefined));
      const { client } = buildClient({ fetchFn, sleepFn, maxRetries: 2 });

      await client.getMovieDetails(438631).catch((caught: unknown) => caught);

      // 1 initial attempt + 2 retries = 3 calls, same cadence as the 5xx case.
      expect(fetchFn).toHaveBeenCalledTimes(3);
      expect(sleepFn).toHaveBeenCalled();
    });

    it('should throw a retryable TmdbUnavailableError, never the raw network error, once retries are exhausted', async () => {
      const fetchFn = jest.fn<TmdbFetchFn>(() => Promise.reject(new Error('ECONNREFUSED')));
      const sleepFn = jest.fn<SleepFn>(() => Promise.resolve(undefined));
      const { client } = buildClient({ fetchFn, sleepFn, maxRetries: 1 });

      const error = await client.getMovieDetails(438631).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(TmdbUnavailableError);
      expect((error as TmdbUnavailableError).retryable).toBe(true);
    });

    it('should behave identically for getShowDetails and searchByTitle (not just getMovieDetails)', async () => {
      const fetchFn = jest.fn<TmdbFetchFn>(() => Promise.reject(new TypeError('fetch failed')));
      const { client } = buildClient({ fetchFn, sleepFn: jest.fn<SleepFn>(() => Promise.resolve(undefined)), maxRetries: 0 });

      const showError = await client.getShowDetails(1399).catch((caught: unknown) => caught);
      const searchError = await client
        .searchByTitle({ title: 'Dune', year: null, mediaType: 'MOVIE' })
        .catch((caught: unknown) => caught);

      expect(showError).toBeInstanceOf(TmdbUnavailableError);
      expect(searchError).toBeInstanceOf(TmdbUnavailableError);
    });
  });

  describe('findByExternalId', () => {
    describe('input validation before any network call (security: tvdbId/imdbId come from an untrusted M1 import CSV)', () => {
      /**
       * NOTE FOR GREEN-PHASE DEVELOPER (security finding):
       * Unlike `searchByTitle` (`searchQuerySchema.parse`) and
       * `getMovieDetails`/`getShowDetails` (`tmdbIdSchema.parse`),
       * `findByExternalId` currently runs NO zod validation at all before
       * calling `resolveExternalIdParams` and issuing the network request —
       * a malformed/hostile CSV row (e.g. a non-integer or negative tvdbId,
       * or a garbage imdbId) sails straight through to `buildUrl`/`fetchFn`.
       * Fix: at the top of `findByExternalId`, `.parse()` `query.tvdbId`
       * with `externalTvdbIdSchema` and `query.imdbId` with
       * `externalImdbIdSchema` (both newly added to
       * packages/shared/src/contracts/catalog.contract.ts for this purpose),
       * mirroring the existing `searchQuerySchema`/`tmdbIdSchema` pattern,
       * so invalid input is rejected BEFORE ever reaching the network.
       * Until fixed, every test below fails: `fetchFn` IS called instead of
       * the promise rejecting beforehand.
       */
      it('should reject a non-integer tvdbId without calling fetch', async () => {
        const { client, fetchFn } = buildClient();

        await expect(client.findByExternalId({ tvdbId: 1.5 })).rejects.toThrow();
        expect(fetchFn).not.toHaveBeenCalled();
      });

      it('should reject a negative tvdbId without calling fetch', async () => {
        const { client, fetchFn } = buildClient();

        await expect(client.findByExternalId({ tvdbId: -1 })).rejects.toThrow();
        expect(fetchFn).not.toHaveBeenCalled();
      });

      it('should reject a zero tvdbId without calling fetch', async () => {
        const { client, fetchFn } = buildClient();

        await expect(client.findByExternalId({ tvdbId: 0 })).rejects.toThrow();
        expect(fetchFn).not.toHaveBeenCalled();
      });

      it('should reject a malformed imdbId (not matching ^tt\\d+$) without calling fetch', async () => {
        const { client, fetchFn } = buildClient();

        await expect(client.findByExternalId({ imdbId: 'not-an-imdb-id' })).rejects.toThrow();
        expect(fetchFn).not.toHaveBeenCalled();
      });

      it('should reject an imdbId missing the required "tt" prefix without calling fetch', async () => {
        const { client, fetchFn } = buildClient();

        await expect(client.findByExternalId({ imdbId: '0944947' })).rejects.toThrow();
        expect(fetchFn).not.toHaveBeenCalled();
      });
    });
  });

  describe('internal concurrency limiter', () => {
    it('should never have more than concurrencyLimit season-detail requests in flight at once', async () => {
      const concurrencyLimit = 2;
      let active = 0;
      let maxActive = 0;
      const showWithManySeasons = {
        ...TMDB_SHOW_RESPONSE,
        seasons: [1, 2, 3, 4, 5].map((seasonNumber) => ({
          season_number: seasonNumber,
          name: `Season ${seasonNumber}`,
          overview: null,
          poster_path: null,
          air_date: null,
        })),
      };
      const fetchFn = jest.fn<TmdbFetchFn>((url: string) => {
        if (!url.includes('/season/')) {
          return Promise.resolve(jsonResponse(200, showWithManySeasons));
        }
        active += 1;
        maxActive = Math.max(maxActive, active);
        return new Promise<TmdbFetchResponse>((resolve) => {
          queueMicrotask(() => {
            active -= 1;
            resolve(jsonResponse(200, TMDB_SEASON_RESPONSE));
          });
        });
      });
      const { client } = buildClient({ fetchFn, concurrencyLimit });

      const result = await client.getShowDetails(1399);

      expect(result.seasons).toHaveLength(5);
      expect(maxActive).toBeLessThanOrEqual(concurrencyLimit);
    });
  });
});

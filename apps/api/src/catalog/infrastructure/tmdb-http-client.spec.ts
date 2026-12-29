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

const TMDB_WATCH_PROVIDERS_RESPONSE = {
  id: 1399,
  results: {
    FR: {
      link: 'https://www.themoviedb.org/tv/1399-game-of-thrones/watch?locale=FR',
      flatrate: [
        { provider_id: 8, provider_name: 'Netflix', logo_path: '/netflix.jpg', display_priority: 2 },
        { provider_id: 119, provider_name: 'OCS', logo_path: '/ocs.jpg', display_priority: 0 },
      ],
      rent: [{ provider_id: 2, provider_name: 'Apple TV', logo_path: null, display_priority: 1 }],
      buy: [],
    },
    US: {
      link: 'https://www.themoviedb.org/tv/1399-game-of-thrones/watch?locale=US',
      flatrate: [
        { provider_id: 8, provider_name: 'Netflix', logo_path: '/netflix-us.jpg', display_priority: 0 },
      ],
      rent: [],
      buy: [],
    },
  },
};

const TMDB_WATCH_PROVIDERS_RESPONSE_NO_FR = {
  id: 550,
  results: {
    US: {
      link: 'https://www.themoviedb.org/movie/550-fight-club/watch?locale=US',
      flatrate: [
        { provider_id: 8, provider_name: 'Netflix', logo_path: '/netflix-us.jpg', display_priority: 0 },
      ],
      rent: [],
      buy: [],
    },
  },
};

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

  describe('searchByTitle resilience to a malformed individual result (bug: one bad TMDB hit crashes the whole search)', () => {
    /**
     * NOTE FOR GREEN-PHASE DEVELOPER (bug: malformed TMDB search result
     * crashes the entire search):
     * `searchByTitle` maps every raw TMDB hit through `mapSearchHit`
     * (tmdb-http-client.ts), which ends with a bare
     * `mediaSearchResultSchema.parse(...)` — a `.strict()` zod schema
     * requiring `title: z.string().min(1)` and, when not `null`,
     * `originalTitle`/`posterPath: z.string().min(1)`. That `.parse()` runs
     * INSIDE the `.map()` call in `searchByTitle`
     * (`(body.results ?? []).map((hit) => this.mapSearchHit(hit, ...))`), so
     * a SINGLE malformed hit anywhere in `body.results` — an empty/absent
     * title, or an empty-string `poster_path`/`original_title` (TMDB sends
     * `""`, not `null`, for genuinely missing artwork/original-title data)
     * — throws a ZodError that propagates straight out of `.map()` and
     * fails the ENTIRE search, discarding every other, perfectly valid,
     * result on the same page. Real-world manifestation: "unexpected error
     * while resolving title" for e.g. "Ghost Rider: The Final Ride".
     *
     * Required fix:
     *  - In `mapSearchHit`, use `mediaSearchResultSchema.safeParse(...)`
     *    instead of `.parse(...)`; before validating, coerce `''` → `null`
     *    for `posterPath` and `originalTitle` (TMDB's empty-string
     *    convention for "missing" is not a valid non-null value per the
     *    shared schema, but IS a valid null one); when `safeParse` still
     *    reports `success: false` (e.g. title genuinely empty/absent),
     *    return `null` from `mapSearchHit` instead of throwing — i.e. skip
     *    that hit.
     *  - An unparseable/garbage date is already handled by the existing
     *    `extractYear` helper (returns `null`, never throws) — no change
     *    needed there.
     *  - In `searchByTitle`, filter the `null`s out of `results` before
     *    returning, in BOTH call shapes: the flat `MediaSearchHit[]` array
     *    AND the paginated `TmdbSearchPage.results` array.
     *
     * Until fixed, every test below marked "[RED...]" fails because the
     * returned promise REJECTS with a ZodError instead of resolving with
     * the filtered/coerced result set.
     */

    it('should drop a result with an empty title and still return the other valid results ({year} mode, MOVIE) [RED: throws ZodError today]', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() =>
          Promise.resolve(
            jsonResponse(200, {
              results: [
                {
                  id: 1,
                  title: 'Dune',
                  original_title: 'Dune',
                  poster_path: '/dune.jpg',
                  release_date: '2021-09-15',
                },
                { id: 2, title: '', original_title: '', poster_path: '', release_date: '2024-01-01' },
                {
                  id: 3,
                  title: 'Ghost Rider: The Final Ride',
                  original_title: 'Ghost Rider: The Final Ride',
                  poster_path: '/ghost-rider.jpg',
                  release_date: '2024-06-01',
                },
              ],
            }),
          ),
        ),
      });

      const hits = await client.searchByTitle({ title: 'ghost', year: null, mediaType: 'MOVIE' });

      expect(hits).toHaveLength(2);
      expect(hits.map((hit) => hit.tmdbId)).toEqual([1, 3]);
    });

    it('should keep a valid result whose poster_path is an empty string, coercing posterPath to null instead of dropping/throwing [RED: throws ZodError today]', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() =>
          Promise.resolve(
            jsonResponse(200, {
              results: [
                {
                  id: 42,
                  title: 'Some Movie Without A Poster',
                  original_title: '',
                  poster_path: '',
                  release_date: '2020-01-01',
                },
              ],
            }),
          ),
        ),
      });

      const hits = await client.searchByTitle({ title: 'some movie', year: null, mediaType: 'MOVIE' });

      expect(hits).toEqual([
        {
          tmdbId: 42,
          title: 'Some Movie Without A Poster',
          originalTitle: null,
          year: 2020,
          posterPath: null,
          mediaType: 'MOVIE',
        },
      ]);
    });

    it('should drop a SHOW result with an empty name while keeping a valid one on the same page [RED: throws ZodError today]', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() =>
          Promise.resolve(
            jsonResponse(200, {
              results: [
                { id: 10, name: '', original_name: '', poster_path: null, first_air_date: '2011-04-17' },
                {
                  id: 11,
                  name: 'Some Valid Show',
                  original_name: 'Some Valid Show',
                  poster_path: '/valid.jpg',
                  first_air_date: 'not-a-date',
                },
              ],
            }),
          ),
        ),
      });

      const hits = await client.searchByTitle({ title: 'show', year: null, mediaType: 'SHOW' });

      // NB: a malformed `first_air_date` alone is NOT independently RED —
      // `extractYear` already tolerates it and returns `year: null` without
      // throwing (verified separately; no dedicated test needed for that in
      // isolation). This case is RED solely because of the *other* record
      // (empty `name`) in the same response array; it is written this way
      // (combining both anomalies) to also pin down, once the empty-name
      // record is correctly dropped instead of thrown, that the surviving
      // record's year is correctly `null` rather than causing some other
      // secondary failure.
      expect(hits).toEqual([
        {
          tmdbId: 11,
          title: 'Some Valid Show',
          originalTitle: 'Some Valid Show',
          year: null,
          posterPath: '/valid.jpg',
          mediaType: 'SHOW',
        },
      ]);
    });

    it('should filter malformed results out of the paginated envelope ({page} mode) while preserving page/totalPages/totalResults [RED: throws ZodError today]', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() =>
          Promise.resolve(
            jsonResponse(200, {
              page: 1,
              total_pages: 5,
              total_results: 42,
              results: [
                {
                  id: 1,
                  title: 'Valid One',
                  original_title: 'Valid One',
                  poster_path: '/one.jpg',
                  release_date: '2019-05-01',
                },
                { id: 2, title: '', original_title: null, poster_path: null, release_date: '2020-01-01' },
                {
                  id: 3,
                  title: 'Valid Two',
                  original_title: 'Valid Two',
                  poster_path: '/two.jpg',
                  release_date: '2022-02-02',
                },
              ],
            }),
          ),
        ),
      });

      const page = await client.searchByTitle({ title: 'valid', mediaType: 'MOVIE', page: 1 });

      expect(page.page).toBe(1);
      expect(page.totalPages).toBe(5);
      expect(page.totalResults).toBe(42);
      expect(page.results.map((hit) => hit.tmdbId)).toEqual([1, 3]);
    });

    it('should return every result unchanged when the whole page is already well-formed (non-regression guard — must stay green before AND after the fix)', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(200, TMDB_SEARCH_RESPONSE))),
      });

      const hits = await client.searchByTitle({ title: 'Game of Thrones', year: 2011, mediaType: 'SHOW' });

      // This case does NOT exercise mapSearchHit's error path at all — every
      // field in TMDB_SEARCH_RESPONSE is already well-formed — so it PASSES
      // today, before any fix, exactly as it must keep passing after the
      // fix. Its purpose is to guard against a Green-phase implementation
      // that over-corrects (e.g. accidentally drops or mutates valid
      // results while making malformed ones resilient).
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

  describe('getWatchProviders (not yet implemented on TmdbHttpClient — E5 tranche 1, "Où regarder")', () => {
    /**
     * NOTE FOR GREEN-PHASE DEVELOPER:
     * `TmdbHttpClient` has no `getWatchProviders` method today. Add:
     *
     *   async getWatchProviders(query: {
     *     mediaType: CatalogMediaType; tmdbId: number; region: string;
     *   }): Promise<WatchProvidersResponse> {
     *     tmdbIdSchema.parse(query.tmdbId);
     *     const path = query.mediaType === 'SHOW'
     *       ? `/tv/${query.tmdbId}/watch/providers`
     *       : `/movie/${query.tmdbId}/watch/providers`;
     *     const body = (await this.requestJson(this.buildUrl(path))) as TmdbWatchProvidersResponse;
     *     return this.mapWatchProviders(body, query.region);
     *   }
     *
     * `mapWatchProviders(raw, region)`:
     *  - reads `raw.results[region]` — TMDB returns EVERY region in a single
     *    response; no `region` query param is ever sent to TMDB itself, the
     *    client filters client-side (anti-SSRF guard stays untouched: the
     *    URL is still built purely from `apiBaseUrl` + a path derived only
     *    from `mediaType`/`tmdbId`, never from `region`).
     *  - if that region key is absent from `raw.results`, return
     *    `{ region, link: null, flatrate: [], rent: [], buy: [] }` — NOT an
     *    error (see the dedicated test below).
     *  - otherwise map each of `flatrate`/`rent`/`buy` from
     *    `{ provider_id, provider_name, logo_path, display_priority }` to
     *    `{ providerId, name, logoPath }`, SORTED by `display_priority`
     *    ascending (TMDB's own recommended display order — the raw arrays
     *    are NOT already sorted).
     *  - validate the mapped object against `watchProvidersResponseSchema`
     *    (`@arcatv/shared`, itself not yet added — see
     *    packages/shared/tests/catalog-watch-providers.contract.spec.ts)
     *    before returning, mirroring every other `map*` method in this file.
     *  - reuses the EXISTING `buildUrl`/`requestJson` — no new host-deriving
     *    logic, no new retry/backoff logic: 404 → MediaNotFoundError,
     *    429/5xx-exhausted/timeout/network-error → TmdbUnavailableError
     *    (retryable), exactly like every other method here.
     *
     * Until implemented, every test below fails with
     * `TypeError: client.getWatchProviders is not a function`.
     */

    it('should build the /tv/{id}/watch/providers URL for a SHOW query [RED: getWatchProviders does not exist yet]', async () => {
      const { client, fetchFn } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(200, TMDB_WATCH_PROVIDERS_RESPONSE))),
      });

      await client.getWatchProviders({ mediaType: 'SHOW', tmdbId: 1399, region: 'FR' });

      const calledUrl = fetchFn.mock.calls[0]?.[0] as string;
      expect(calledUrl.startsWith(API_BASE_URL)).toBe(true);
      expect(calledUrl).toContain('/tv/1399/watch/providers');
    });

    it('should build the /movie/{id}/watch/providers URL for a MOVIE query [RED: getWatchProviders does not exist yet]', async () => {
      const { client, fetchFn } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() =>
          Promise.resolve(jsonResponse(200, TMDB_WATCH_PROVIDERS_RESPONSE_NO_FR)),
        ),
      });

      await client.getWatchProviders({ mediaType: 'MOVIE', tmdbId: 550, region: 'US' });

      const calledUrl = fetchFn.mock.calls[0]?.[0] as string;
      expect(calledUrl.startsWith(API_BASE_URL)).toBe(true);
      expect(calledUrl).toContain('/movie/550/watch/providers');
    });

    it("should map the requested region's providers, sorted by display_priority ascending, across flatrate/rent/buy [RED: getWatchProviders does not exist yet]", async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(200, TMDB_WATCH_PROVIDERS_RESPONSE))),
      });

      const result = await client.getWatchProviders({
        mediaType: 'SHOW',
        tmdbId: 1399,
        region: 'FR',
      });

      expect(result).toEqual({
        region: 'FR',
        link: 'https://www.themoviedb.org/tv/1399-game-of-thrones/watch?locale=FR',
        flatrate: [
          { providerId: 119, name: 'OCS', logoPath: '/ocs.jpg' },
          { providerId: 8, name: 'Netflix', logoPath: '/netflix.jpg' },
        ],
        rent: [{ providerId: 2, name: 'Apple TV', logoPath: null }],
        buy: [],
      });
    });

    it("should return empty lists and a null link (not an error) when the requested region is absent from TMDB's results [RED: getWatchProviders does not exist yet]", async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() =>
          Promise.resolve(jsonResponse(200, TMDB_WATCH_PROVIDERS_RESPONSE_NO_FR)),
        ),
      });

      const result = await client.getWatchProviders({
        mediaType: 'MOVIE',
        tmdbId: 550,
        region: 'FR',
      });

      expect(result).toEqual({ region: 'FR', link: null, flatrate: [], rent: [], buy: [] });
    });

    it('should reject a non-positive tmdbId without calling fetch [RED: getWatchProviders does not exist yet]', async () => {
      const { client, fetchFn } = buildClient();

      await expect(
        client.getWatchProviders({ mediaType: 'SHOW', tmdbId: -1, region: 'FR' }),
      ).rejects.toThrow();
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('should throw MediaNotFoundError for a 404 [RED: getWatchProviders does not exist yet]', async () => {
      const { client } = buildClient({
        fetchFn: jest.fn<TmdbFetchFn>(() => Promise.resolve(jsonResponse(404, { status_message: 'not found' }))),
      });

      await expect(
        client.getWatchProviders({ mediaType: 'SHOW', tmdbId: 99999999, region: 'FR' }),
      ).rejects.toBeInstanceOf(MediaNotFoundError);
    });

    it('should throw a retryable TmdbUnavailableError once retries are exhausted (5xx) [RED: getWatchProviders does not exist yet]', async () => {
      const fetchFn = jest.fn<TmdbFetchFn>(() =>
        Promise.resolve(jsonResponse(503, { status_message: 'service unavailable' })),
      );
      const sleepFn = jest.fn<SleepFn>(() => Promise.resolve(undefined));
      const { client } = buildClient({ fetchFn, sleepFn, maxRetries: 1 });

      const error = await client
        .getWatchProviders({ mediaType: 'MOVIE', tmdbId: 438631, region: 'FR' })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(TmdbUnavailableError);
      expect((error as TmdbUnavailableError).retryable).toBe(true);
    });
  });
});

describe('TMDB movie collections', () => {
  it('searches translated collection names and skips invalid results', async () => {
    const fetchFn = jest.fn<TmdbFetchFn>().mockResolvedValue(
      jsonResponse(200, { results: [{ id: 8, name: 'Saga des îles', poster_path: '/saga.jpg' }, { id: 9 }] }),
    );
    const client = new TmdbHttpClient({ apiBaseUrl: API_BASE_URL, apiKey: API_KEY, fetchFn });

    await expect(client.searchCollections('Saga des îles', 'fr')).resolves.toEqual([
      { tmdbId: 8, name: 'Saga des îles', posterPath: '/saga.jpg' },
    ]);
    const url = new URL(fetchFn.mock.calls[0]![0]);
    expect(url.pathname).toBe('/3/search/collection');
    expect(url.searchParams.get('query')).toBe('Saga des îles');
    expect(url.searchParams.get('language')).toBe('fr');
    expect(url.searchParams.get('include_adult')).toBe('false');
  });

  it('returns the released movies in date order and drops duplicates', async () => {
    const early = { id: 3, title: 'First', release_date: '2002-01-03', media_type: 'movie' };
    const late = { id: 2, title: 'Second', release_date: '2002-12-01', media_type: 'movie' };
    const fetchFn = jest.fn<TmdbFetchFn>().mockResolvedValue(
      jsonResponse(200, {
        id: 8,
        name: 'Saga',
        parts: [
          late, early, early,
          { id: 4, title: 'Upcoming', release_date: '2199-01-01' },
          { id: 5, title: 'Unknown date' },
          { id: 6, title: 'Series', release_date: '2003-01-01', media_type: 'tv' },
        ],
      }),
    );
    const client = new TmdbHttpClient({ apiBaseUrl: API_BASE_URL, apiKey: API_KEY, fetchFn });

    const collection = await client.getCollection(8);
    expect(collection.movies.map(({ tmdbId }) => tmdbId)).toEqual([3, 2]);
    expect(new URL(fetchFn.mock.calls[0]![0]).pathname).toBe('/3/collection/8');
  });
});

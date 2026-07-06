import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  MAX_SEARCH_QUERY_LENGTH,
  movieAggregateSchema,
  searchCatalogResultSchema,
  showAggregateSchema,
  type ProblemDetails,
} from '@bingelog/shared';
import { describe, expect, it, jest, beforeAll, beforeEach, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import type { CatalogMediaType } from '../src/catalog/application/ports/catalog-media-type.js';
import { MediaNotFoundError, TmdbUnavailableError } from '../src/catalog/domain/errors.js';
import { SystemClock } from '../src/catalog/infrastructure/system-clock.js';
import { TmdbHttpClient, type TmdbSearchPage } from '../src/catalog/infrastructure/tmdb-http-client.js';

/**
 * `TmdbHttpClient.searchByTitle` is overloaded (see tmdb-http-client.ts):
 *  - `(query: { title, year, mediaType }) => Promise<MediaSearchHit[]>` — used
 *    by ResolveMediaByTitleUseCase, not exercised anywhere in this file.
 *  - `(query: { title, mediaType, page }) => Promise<TmdbSearchPage>` — the
 *    shape `SearchCatalogTmdbProviderAdapter` actually calls, which is the
 *    only shape `GET /api/v1/catalog/search` (tested below) ever triggers.
 * `jest.fn<T>()`/`jest.Mock<T>`'s `mockImplementation(fn: T)` requires `fn` to
 * satisfy EVERY overload of `T` at once (unlike `mockResolvedValue`, which
 * resolves `T` through `ReturnType<T>` and only sees the last one) — typing
 * the mock against the full `TmdbHttpClient['searchByTitle']` would force
 * every mock implementation below to also satisfy the unused array-returning
 * overload. This dedicated alias picks the one real overload this suite
 * actually drives, still taken straight from `TmdbHttpClient`'s own exported
 * types (`CatalogMediaType`, `TmdbSearchPage`), not invented locally.
 */
type SearchCatalogTmdbSearchFn = (query: {
  title: string;
  mediaType: CatalogMediaType;
  page: number;
}) => Promise<TmdbSearchPage>;

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER
// ============================================================================
// None of the three routes below exist yet: `CatalogModule` currently
// exports only use-cases, no controller (see catalog.module.ts). Every test
// in this file is RED today because the app has no matching route — Nest's
// default 404 handler answers every request here, which the app-wide
// `ProblemDetailsFilter` turns into a 404 problem+json body regardless of
// what the test expects (200/400/404/503/429). That is expected; it is not
// a bug in this spec.
//
// Required to go GREEN — routes, request validation, response shape:
//
//   GET /api/v1/catalog/search?query=&type=show|movie|all&page=N
//     - New `CatalogController` (interface/catalog.controller.ts), new query
//       DTO via `createZodDto(searchCatalogQuerySchema)`
//       (@bingelog/shared — already implemented, see catalog.contract.ts).
//     - New `SearchCatalogUseCase` (search-catalog.use-case.ts) + a
//       `SearchCatalogTmdbProviderPort` adapter around `TmdbHttpClient`.
//       `TmdbHttpClient.searchByTitle` currently sends no `page` param and
//       discards TMDB's own `page`/`total_pages`/`total_results` response
//       fields (see `TmdbSearchResponse`, tmdb-http-client.ts) — extend it
//       (or add a dedicated method) to actually thread pagination through.
//       See search-catalog.use-case.spec.ts for the exact port contract and
//       the `type: 'all'` merge convention.
//     - Response body: `searchCatalogResultSchema` (@bingelog/shared).
//     - 200 on success (incl. zero results — an empty `results: []` array is
//       a normal, valid response, NOT a 404).
//     - 400 problem+json for: missing/empty/too-long `query`, invalid `type`,
//       non-integer/non-positive `page` — all BEFORE any TMDB call.
//     - 503 problem+json (code `TMDB_UNAVAILABLE`) when the provider is down
//       — `SearchCatalogUseCase` throws `TmdbUnavailableError` directly (see
//       its spec for why), caught by `CatalogErrorFilter`
//       (`@UseFilters(CatalogErrorFilter)` on the controller, mirroring
//       `@UseFilters(AccountErrorFilter)` on `AccountController`).
//     - Rate-limited: see catalog-rate-limit.e2e-spec.ts.
//
//   GET /api/v1/catalog/shows/:tmdbId
//     - New path-param DTO via `createZodDto(catalogTmdbIdParamSchema)`.
//     - Calls the EXISTING `GetOrSyncShowUseCase` to upsert the cache, then
//       reads back the full show+seasons+episodes tree to build the
//       response body (`GetOrSyncShowUseCase.execute()` only returns
//       `{ status, showId }` today — it does not return fiche data itself,
//       so the controller needs an additional read path, e.g. a small
//       `GetShowDetails` query object/use-case reading via
//       `PrismaCatalogCacheRepository`, or extend the cache adapter with a
//       `findAggregateByTmdbId`-style method. This file does not mandate
//       which shape that read path takes internally — only the HTTP
//       contract below).
//     - Response body: `showAggregateSchema` (@bingelog/shared).
//     - The controller must translate `GetOrSyncShowUseCase`'s
//       result-as-value into either a 200 (status: 'synced') or a *thrown*
//       `MediaNotFoundError` (status: 'not_found') / `TmdbUnavailableError`
//       (status: 'provider_error') for `CatalogErrorFilter` to map — the
//       use-case itself is unchanged (still error-as-value, since its other
//       caller is the future M1 import pipeline).
//     - 400 before any network call for a non-integer or non-positive
//       `:tmdbId`.
//     - 404 problem+json (code `MEDIA_NOT_FOUND`) when TMDB has no such show.
//     - 503 problem+json (code `TMDB_UNAVAILABLE`) when TMDB is down — see
//       catalog-error.filter.spec.ts: this requires updating
//       `CatalogErrorFilter`'s `TmdbUnavailableError` mapping from 502 to 503.
//
//   GET /api/v1/catalog/movies/:tmdbId
//     - Same shape as /shows/:tmdbId but backed by the new
//       `GetMovieDetailsUseCase` (get-movie-details.use-case.ts — see its
//       spec for the exact contract) instead of `GetOrSyncShowUseCase`.
//     - Response body: `movieAggregateSchema` (@bingelog/shared).
//
// Security (all three routes):
//   - Validation must run BEFORE any TMDB call (asserted below via
//     `tmdbClient.*` mock call counts).
//   - No response body (success, 4xx, or 503) may ever contain the TMDB API
//     key. This suite sets `TMDB_API_KEY` to a literal marker string and
//     asserts it never appears in any response body across every test.
//
// Attribution (InitialPrompt.md §3, TMDB attribution requirement): NOT
// tested here. `showAggregateSchema`/`movieAggregateSchema` deliberately do
// NOT carry a `source`/`attribution` field (see their doc comments in
// catalog.contract.ts) — crediting TMDB ("The content ... is provided by
// TMDB") is treated as a front-end (footer/about-page) concern, out of scope
// for M0's backend response shape. Revisit only if a future ticket makes
// attribution a per-response backend concern (e.g. a locale-specific TMDB
// terms link) rather than a static front-end footer.
// ============================================================================

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMDB_SECRET_MARKER = 'super-secret-tmdb-key-must-never-leak-into-a-response';

interface FakeMovieFiche {
  tmdbId: number;
  imdbId: string | null;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  releaseDate: string | null;
  runtimeMinutes: number | null;
}

interface FakeShowDetails {
  show: {
    tmdbId: number;
    tvdbId: number | null;
    imdbId: string | null;
    title: string;
    originalTitle: string | null;
    overview: string | null;
    posterPath: string | null;
    firstAirDate: string | null;
  };
  seasons: Array<{
    season: {
      tmdbId: number | null;
      seasonNumber: number;
      title: string | null;
      overview: string | null;
      posterPath: string | null;
      airDate: string | null;
    };
    episodes: Array<{
      tmdbId: number | null;
      episodeNumber: number;
      title: string | null;
      overview: string | null;
      airDate: string | null;
      runtimeMinutes: number | null;
    }>;
  }>;
}

/**
 * Test-controlled clock overriding `SystemClock` — `CatalogModule`'s DI token
 * for the `ClockPort` consumed by `GetOrSyncShowUseCase`/`GetMovieDetailsUseCase`
 * (see clock.port.ts / system-clock.ts). This is the fix for Defect 2 (cache
 * freshness coupled to the wall-clock): previously, the only way to observe
 * "cache hit when fresh" vs. "re-fetch when stale" in this suite was to race
 * two real HTTP round trips against `CatalogModule`'s TTL constants — which
 * forced `SHOW_CACHE_FRESHNESS_TTL_MS`/`MOVIE_CACHE_FRESHNESS_TTL_MS` down to
 * absurd tens-of-milliseconds values (see the doc comment above those
 * constants in catalog.module.ts) purely to make the timing work out, and
 * still left this suite one slow CI run away from flaking.
 *
 * `now()` is pinned at `bootRealMs` — captured once, in this class's
 * constructor, which runs in `beforeAll` before the app (and thus before any
 * request) exists — plus an `offsetMs` that every test starts at `0` (reset
 * in the top-level `beforeEach`). Crucially, `PrismaCatalogCacheRepository`
 * (`upsertShow`/`upsertMovie`) stamps `metadata_synced_at` with the REAL wall
 * clock (`new Date()`), never through this port — so with `offsetMs = 0`,
 * `now() - metadataSyncedAt` is always `<= 0` for any row cached during the
 * test run: every freshly-cached row reads as fresh, *unconditionally*,
 * regardless of whatever freshness TTL `CatalogModule` is configured with and
 * regardless of how long the HTTP/Postgres round trips actually take.
 * `advanceFarIntoTheFuture()` flips that deliberately: it jumps `now()` ~10
 * years ahead, past any freshness TTL a real production config could
 * plausibly hold (even a generous one, e.g. 30 days for movies), so a test
 * can force a stale read deterministically, without a real `sleep` and
 * without depending on the configured TTL's exact value.
 *
 * NOTE FOR THE DEVELOPER: this override is what makes it safe for
 * `catalog.module.ts` to carry a realistic production TTL instead of the
 * current 40ms/23ms placeholders (see that file's `SHOW_CACHE_FRESHNESS_TTL_MS`
 * / `MOVIE_CACHE_FRESHNESS_TTL_MS` doc comment, which is now stale and should
 * be updated together with the values) — nothing in this suite depends on
 * those constants being tiny anymore. Suggested realistic values: shows
 * ~12h (`12 * 60 * 60 * 1000`), movies ~30d (`30 * 24 * 60 * 60 * 1000`) —
 * see this file's own handoff summary (outside this repo) for the full
 * rationale, including the open question of a shorter TTL for
 * still-"returning" shows specifically, which the current data model
 * (`ShowFiche` has no status field) does not yet support.
 */
class FakeClock {
  private readonly bootRealMs = Date.now();
  private offsetMs = 0;

  now(): Date {
    return new Date(this.bootRealMs + this.offsetMs);
  }

  reset(): void {
    this.offsetMs = 0;
  }

  /** Jumps "now" ~10 years ahead — past any realistic production TTL. */
  advanceFarIntoTheFuture(): void {
    this.offsetMs = 1000 * 60 * 60 * 24 * 365 * 10;
  }
}

describe('catalog HTTP endpoints (e2e)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;
  let clock: FakeClock;
  let tmdbClient: {
    searchByTitle: jest.Mock<SearchCatalogTmdbSearchFn>;
    getMovieDetails: jest.Mock<TmdbHttpClient['getMovieDetails']>;
    getShowDetails: jest.Mock<TmdbHttpClient['getShowDetails']>;
    findByExternalId: jest.Mock<TmdbHttpClient['findByExternalId']>;
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('bingelog_test')
      .withUsername('bingelog')
      .withPassword('bingelog')
      .start();

    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = 'test-access-secret-not-used-in-production';
    process.env['TMDB_API_KEY'] = TMDB_SECRET_MARKER;

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // `TmdbHttpClient` is the one true external dependency here (InitialPrompt.md
    // §3: no real network calls in tests) — everything else (Postgres via
    // testcontainers, the real Nest DI graph) is real. This is analogous to
    // apps/api/test/catalog-cache.integration-spec.ts using a real Postgres
    // but never a real TMDB.
    tmdbClient = {
      searchByTitle: jest.fn<SearchCatalogTmdbSearchFn>(),
      getMovieDetails: jest.fn<TmdbHttpClient['getMovieDetails']>(),
      getShowDetails: jest.fn<TmdbHttpClient['getShowDetails']>(),
      findByExternalId: jest.fn<TmdbHttpClient['findByExternalId']>(),
    };
    clock = new FakeClock();

    // `tmdbClient` is typed against `TmdbHttpClient`'s own real method
    // signatures (`TmdbHttpClient['searchByTitle']` etc.) rather than bare
    // `jest.Mock` — mirroring the `jest.fn<TmdbFetchFn>()` pattern already
    // used in tmdb-http-client.spec.ts — so `tsc --noEmit` actually catches a
    // mock call that drifts from the real class instead of silently widening
    // every mock to `Mock<UnknownFunction>` and only ever failing at runtime,
    // if at all.
    //
    // `SystemClock` is also overridden here, with the test-controlled
    // `FakeClock` declared above — see its doc comment for why: it decouples
    // the cache-freshness tests further down from real wall-clock timing, so
    // `CatalogModule` no longer needs an artificially tiny TTL to make this
    // suite's timing work out.
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TmdbHttpClient)
      .useValue(tmdbClient)
      .overrideProvider(SystemClock)
      .useValue(clock)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ZodValidationPipe());
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
    await container.stop();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    // Every test starts with the clock pinned back at `bootRealMs` (see
    // FakeClock's doc comment) — only the dedicated "stale cache" tests below
    // explicitly call `clock.advanceFarIntoTheFuture()`, and only for their
    // own duration.
    clock.reset();
  });

  function httpServer(): Parameters<typeof request>[0] {
    return app.getHttpServer() as Parameters<typeof request>[0];
  }

  describe('GET /api/v1/catalog/search', () => {
    it('returns 200 with a normalized paginated envelope for a valid query (default type=all)', async () => {
      tmdbClient.searchByTitle.mockImplementation(
        (query: { mediaType: 'SHOW' | 'MOVIE' }) =>
          Promise.resolve(
            query.mediaType === 'SHOW'
              ? {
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
                      mediaType: 'SHOW',
                    },
                  ],
                }
              : { page: 1, totalPages: 0, totalResults: 0, results: [] },
          ),
      );

      const response = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'Game of Thrones' });

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('application/json');
      expect(searchCatalogResultSchema.safeParse(response.body).success).toBe(true);
    });

    it('returns 200 with an empty results array (not a 404) when nothing matches', async () => {
      tmdbClient.searchByTitle.mockResolvedValue({ page: 1, totalPages: 0, totalResults: 0, results: [] });

      const response = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'Completely Unknown Title Xyz' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ totalResults: 0, results: [] });
    });

    it('rejects a request with no query param at all: 400 problem+json, TMDB never called', async () => {
      const response = await request(httpServer()).get('/api/v1/catalog/search');

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
      expect(tmdbClient.searchByTitle).not.toHaveBeenCalled();
    });

    it('rejects an empty query: 400, TMDB never called', async () => {
      const response = await request(httpServer()).get('/api/v1/catalog/search').query({ query: '' });

      expect(response.status).toBe(400);
      expect(tmdbClient.searchByTitle).not.toHaveBeenCalled();
    });

    it(`rejects a query longer than ${MAX_SEARCH_QUERY_LENGTH} characters: 400, TMDB never called`, async () => {
      const response = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'x'.repeat(MAX_SEARCH_QUERY_LENGTH + 1) });

      expect(response.status).toBe(400);
      expect(tmdbClient.searchByTitle).not.toHaveBeenCalled();
    });

    it('rejects an invalid type: 400, TMDB never called', async () => {
      const response = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'Dune', type: 'album' });

      expect(response.status).toBe(400);
      expect(tmdbClient.searchByTitle).not.toHaveBeenCalled();
    });

    it.each(['0', '-1', 'abc'])(
      'rejects a page of %j: 400, TMDB never called',
      async (page) => {
        const response = await request(httpServer())
          .get('/api/v1/catalog/search')
          .query({ query: 'Dune', page });

        expect(response.status).toBe(400);
        expect(tmdbClient.searchByTitle).not.toHaveBeenCalled();
      },
    );

    /**
     * Pagination ceiling (security audit / review finding, low severity):
     * `searchCatalogQuerySchema.page` is bounded at `MAX_CATALOG_SEARCH_PAGE`
     * (500, see catalog.contract.ts's doc comment) so an unreasonably deep
     * `page` (e.g. `100000`) — a cheap amplification vector against the
     * TMDB-backed search use-case, with no legitimate UI use case — is
     * rejected with 400 *before* any TMDB call, exactly like every other
     * `page` validation failure above.
     */
    it.each(['501', '100000'])(
      'rejects a page beyond the pagination ceiling (%j): 400, TMDB never called',
      async (page) => {
        const response = await request(httpServer())
          .get('/api/v1/catalog/search')
          .query({ query: 'Dune', page });

        expect(response.status).toBe(400);
        expect(response.headers['content-type']).toContain('application/problem+json');
        expect(tmdbClient.searchByTitle).not.toHaveBeenCalled();
      },
    );

    it('returns 503 problem+json (code TMDB_UNAVAILABLE) when the provider is down', async () => {
      tmdbClient.searchByTitle.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer()).get('/api/v1/catalog/search').query({ query: 'Dune' });

      expect(response.status).toBe(503);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });

    it('never leaks the TMDB API key into a validation-error or provider-error response body', async () => {
      tmdbClient.searchByTitle.mockRejectedValue(new TmdbUnavailableError(true));

      const providerErrorResponse = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'Dune' });
      const validationErrorResponse = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: '' });

      expect(JSON.stringify(providerErrorResponse.body)).not.toContain(TMDB_SECRET_MARKER);
      expect(JSON.stringify(validationErrorResponse.body)).not.toContain(TMDB_SECRET_MARKER);
    });
  });

  describe('GET /api/v1/catalog/shows/:tmdbId', () => {
    function buildShowDetails(tmdbId: number): FakeShowDetails {
      return {
        show: {
          tmdbId,
          tvdbId: null,
          imdbId: null,
          title: 'Game of Thrones',
          originalTitle: null,
          overview: null,
          posterPath: null,
          firstAirDate: null,
        },
        seasons: [
          {
            season: {
              tmdbId: null,
              seasonNumber: 1,
              title: 'Season 1',
              overview: null,
              posterPath: null,
              airDate: null,
            },
            episodes: [
              {
                tmdbId: null,
                episodeNumber: 1,
                title: 'Winter Is Coming',
                overview: null,
                airDate: null,
                runtimeMinutes: null,
              },
            ],
          },
        ],
      };
    }

    it('returns 200 with the show+seasons+episodes aggregate and upserts the cache row', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails(1399));

      const response = await request(httpServer()).get('/api/v1/catalog/shows/1399');

      expect(response.status).toBe(200);
      expect(showAggregateSchema.safeParse(response.body).success).toBe(true);
      await expect(prisma.show.findUnique({ where: { tmdbId: 1399 } })).resolves.not.toBeNull();
    });

    it.each(['abc', '1.5'])(
      'rejects a non-integer :tmdbId (%j): 400, TMDB never called',
      async (tmdbId) => {
        const response = await request(httpServer()).get(`/api/v1/catalog/shows/${tmdbId}`);

        expect(response.status).toBe(400);
        expect(tmdbClient.getShowDetails).not.toHaveBeenCalled();
      },
    );

    it.each(['0', '-5'])(
      'rejects a non-positive :tmdbId (%j): 400, TMDB never called',
      async (tmdbId) => {
        const response = await request(httpServer()).get(`/api/v1/catalog/shows/${tmdbId}`);

        expect(response.status).toBe(400);
        expect(tmdbClient.getShowDetails).not.toHaveBeenCalled();
      },
    );

    it('returns 404 problem+json (code MEDIA_NOT_FOUND) when TMDB has no such show', async () => {
      tmdbClient.getShowDetails.mockRejectedValue(new MediaNotFoundError());

      const response = await request(httpServer()).get('/api/v1/catalog/shows/999999999');

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('MEDIA_NOT_FOUND');
    });

    it('returns 503 problem+json (code TMDB_UNAVAILABLE) when TMDB is down', async () => {
      // Dedicated tmdbId, never populated by any other test in this file.
      // With the freshness clock frozen (see FakeClock's doc comment), a
      // tmdbId reused from an earlier passing test would read as fresh
      // forever and short-circuit to a cache hit instead of ever calling
      // TMDB again — this test needs a guaranteed cache MISS, which only an
      // as-yet-unseen tmdbId gives deterministically.
      tmdbClient.getShowDetails.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer()).get('/api/v1/catalog/shows/5030001');

      expect(response.status).toBe(503);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });

    it('only calls TMDB once across two consecutive requests for the same tmdbId (freshness window honored)', async () => {
      // Deterministic thanks to the FakeClock override (see its doc comment
      // and the beforeAll wiring above): the clock is frozen at
      // `bootRealMs`, so the row this first request caches (stamped with the
      // real wall clock by PrismaCatalogCacheRepository) always reads as
      // fresh on the second request, regardless of how long either HTTP
      // round trip actually takes. Complements the "stale cache" test below.
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails(71446));

      await request(httpServer()).get('/api/v1/catalog/shows/71446');
      await request(httpServer()).get('/api/v1/catalog/shows/71446');

      expect(tmdbClient.getShowDetails).toHaveBeenCalledTimes(1);
    });

    it('re-fetches from TMDB once the cached entry is older than the freshness TTL (stale cache), deterministically', async () => {
      const tmdbId = 7100002;
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails(tmdbId));

      await request(httpServer()).get(`/api/v1/catalog/shows/${tmdbId}`);
      expect(tmdbClient.getShowDetails).toHaveBeenCalledTimes(1);

      // Force the cached row to read as stale by moving the injected clock
      // far into the future — not by sleeping for real, and not by relying
      // on CatalogModule's TTL constant being tiny (see FakeClock's doc
      // comment above).
      clock.advanceFarIntoTheFuture();

      await request(httpServer()).get(`/api/v1/catalog/shows/${tmdbId}`);

      expect(tmdbClient.getShowDetails).toHaveBeenCalledTimes(2);
    });
  });

  describe('GET /api/v1/catalog/movies/:tmdbId', () => {
    function buildMovieFiche(tmdbId: number): FakeMovieFiche {
      return {
        tmdbId,
        imdbId: 'tt1160419',
        title: 'Dune',
        originalTitle: 'Dune',
        overview: 'Paul Atreides...',
        posterPath: '/poster.jpg',
        releaseDate: '2021-09-15',
        runtimeMinutes: 155,
      };
    }

    it('returns 200 with the movie aggregate and upserts the cache row', async () => {
      tmdbClient.getMovieDetails.mockResolvedValue(buildMovieFiche(438631));

      const response = await request(httpServer()).get('/api/v1/catalog/movies/438631');

      expect(response.status).toBe(200);
      expect(movieAggregateSchema.safeParse(response.body).success).toBe(true);
      await expect(prisma.movie.findUnique({ where: { tmdbId: 438631 } })).resolves.not.toBeNull();
    });

    it.each(['abc', '1.5'])(
      'rejects a non-integer :tmdbId (%j): 400, TMDB never called',
      async (tmdbId) => {
        const response = await request(httpServer()).get(`/api/v1/catalog/movies/${tmdbId}`);

        expect(response.status).toBe(400);
        expect(tmdbClient.getMovieDetails).not.toHaveBeenCalled();
      },
    );

    it.each(['0', '-5'])(
      'rejects a non-positive :tmdbId (%j): 400, TMDB never called',
      async (tmdbId) => {
        const response = await request(httpServer()).get(`/api/v1/catalog/movies/${tmdbId}`);

        expect(response.status).toBe(400);
        expect(tmdbClient.getMovieDetails).not.toHaveBeenCalled();
      },
    );

    it('returns 404 problem+json (code MEDIA_NOT_FOUND) when TMDB has no such movie', async () => {
      tmdbClient.getMovieDetails.mockRejectedValue(new MediaNotFoundError());

      const response = await request(httpServer()).get('/api/v1/catalog/movies/999999999');

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('MEDIA_NOT_FOUND');
    });

    it('returns 503 problem+json (code TMDB_UNAVAILABLE) when TMDB is down', async () => {
      // Dedicated tmdbId, never populated by any other test in this file —
      // see the equivalent show-side comment above for why that matters once
      // freshness is driven by the frozen FakeClock rather than real timing.
      tmdbClient.getMovieDetails.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer()).get('/api/v1/catalog/movies/5030002');

      expect(response.status).toBe(503);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });

    it('only calls TMDB once across two consecutive requests for the same tmdbId (freshness window honored)', async () => {
      // Deterministic thanks to the FakeClock override — see the show-side
      // equivalent test above and FakeClock's doc comment for the mechanism.
      tmdbClient.getMovieDetails.mockResolvedValue(buildMovieFiche(3000));

      await request(httpServer()).get('/api/v1/catalog/movies/3000');
      await request(httpServer()).get('/api/v1/catalog/movies/3000');

      expect(tmdbClient.getMovieDetails).toHaveBeenCalledTimes(1);
    });

    it('re-fetches from TMDB once the cached entry is older than the freshness TTL (stale cache), deterministically', async () => {
      const tmdbId = 7100003;
      tmdbClient.getMovieDetails.mockResolvedValue(buildMovieFiche(tmdbId));

      await request(httpServer()).get(`/api/v1/catalog/movies/${tmdbId}`);
      expect(tmdbClient.getMovieDetails).toHaveBeenCalledTimes(1);

      // Force the cached row to read as stale deterministically — see the
      // show-side equivalent test above and FakeClock's doc comment.
      clock.advanceFarIntoTheFuture();

      await request(httpServer()).get(`/api/v1/catalog/movies/${tmdbId}`);

      expect(tmdbClient.getMovieDetails).toHaveBeenCalledTimes(2);
    });
  });
});

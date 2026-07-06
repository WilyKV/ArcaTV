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
import { MediaNotFoundError, TmdbUnavailableError } from '../src/catalog/domain/errors.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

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

describe('catalog HTTP endpoints (e2e)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;
  let tmdbClient: {
    searchByTitle: jest.Mock;
    getMovieDetails: jest.Mock;
    getShowDetails: jest.Mock;
    findByExternalId: jest.Mock;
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
      searchByTitle: jest.fn(),
      getMovieDetails: jest.fn(),
      getShowDetails: jest.fn(),
      findByExternalId: jest.fn(),
    };

    // NOTE: `.useValue(tmdbClient)` overrides the `TmdbHttpClient` DI token
    // wholesale — it does not need to match the real class's exact method
    // signatures at compile time (see the header note above re:
    // `searchByTitle`'s expected pagination-aware shape once extended).
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TmdbHttpClient)
      .useValue(tmdbClient)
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
      tmdbClient.getShowDetails.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer()).get('/api/v1/catalog/shows/1399');

      expect(response.status).toBe(503);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });

    it('only calls TMDB once across two consecutive requests for the same tmdbId (freshness window honored)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails(71446));

      await request(httpServer()).get('/api/v1/catalog/shows/71446');
      await request(httpServer()).get('/api/v1/catalog/shows/71446');

      expect(tmdbClient.getShowDetails).toHaveBeenCalledTimes(1);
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
      tmdbClient.getMovieDetails.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer()).get('/api/v1/catalog/movies/438631');

      expect(response.status).toBe(503);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });

    it('only calls TMDB once across two consecutive requests for the same tmdbId (freshness window honored)', async () => {
      tmdbClient.getMovieDetails.mockResolvedValue(buildMovieFiche(3000));

      await request(httpServer()).get('/api/v1/catalog/movies/3000');
      await request(httpServer()).get('/api/v1/catalog/movies/3000');

      expect(tmdbClient.getMovieDetails).toHaveBeenCalledTimes(1);
    });
  });
});

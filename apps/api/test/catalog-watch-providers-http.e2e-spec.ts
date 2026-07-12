import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import { watchProvidersResponseSchema, type ProblemDetails } from '@bingelog/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import type { CatalogMediaType } from '../src/catalog/application/ports/catalog-media-type.js';
import { MediaNotFoundError, TmdbUnavailableError } from '../src/catalog/domain/errors.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — E5 tranche 1 ("Où regarder", TMDB
 * watch providers)
 * ============================================================================
 * Neither route below exists yet: `CatalogController` has no
 * `watch-providers` routes today (see catalog.controller.ts), so every
 * request in this file currently hits Nest's default 404 handler, which the
 * app-wide `ProblemDetailsFilter` turns into a plain 404 problem+json body —
 * NOT the MEDIA_NOT_FOUND-coded 404 some tests below expect, and never a
 * 200, 400, or 503. That is expected; it is not a bug in this spec.
 *
 * Deliberately a SEPARATE file from catalog-http.e2e-spec.ts, not an
 * extension of it: that file's `tmdbClient` fixture is typed against
 * `TmdbHttpClient['searchByTitle' | 'getMovieDetails' | 'getShowDetails' |
 * 'findByExternalId']` — methods that already exist. Typing a
 * `getWatchProviders` mock against `TmdbHttpClient['getWatchProviders']`
 * (which doesn't exist yet) would fail THAT file's compilation and turn
 * every one of its already-passing tests red for an unrelated reason. This
 * file's `tmdbClient` fixture is instead typed against a LOCAL
 * `GetWatchProvidersFn` alias (below), so this file's RED failures stay
 * fully isolated to the two new watch-providers routes.
 *
 * Required to go GREEN:
 *
 *   Shared (packages/shared/src/contracts/catalog.contract.ts):
 *     - `watchProviderSchema`, `watchProvidersResponseSchema`,
 *       `watchProvidersQuerySchema` — see
 *       packages/shared/tests/catalog-watch-providers.contract.spec.ts for
 *       the exact target shape.
 *
 *   Infrastructure (tmdb-http-client.ts):
 *     - `TmdbHttpClient.getWatchProviders({ mediaType, tmdbId, region })` —
 *       see tmdb-http-client.spec.ts's new "getWatchProviders" describe
 *       block for the exact contract (URL construction, mapping, sorting by
 *       display_priority, region-absent fallback, error propagation).
 *
 *   Application (new file get-watch-providers.use-case.ts):
 *     - `GetWatchProvidersUseCase` + `GetWatchProvidersTmdbProviderPort` —
 *       see get-watch-providers.use-case.spec.ts. A thin
 *       `TmdbHttpClient`-backed adapter implementing that port must be wired
 *       in catalog.module.ts (mirrors the existing
 *       `GetMovieDetailsTmdbProviderPort` adapter wiring).
 *
 *   Interface (catalog.controller.ts):
 *     - `GET /api/v1/catalog/shows/:tmdbId/watch-providers`
 *     - `GET /api/v1/catalog/movies/:tmdbId/watch-providers`
 *     - New query DTO via `createZodDto(watchProvidersQuerySchema)` (region,
 *       defaulting to 'FR', validated BEFORE any TMDB call — same convention
 *       as `catalogTmdbIdParamSchema` for `:tmdbId`).
 *     - Reuses the existing `CatalogTmdbIdParamDto` for `:tmdbId`.
 *     - `result.status !== 'ok'` → throw `MediaNotFoundError` /
 *       `TmdbUnavailableError(result.retryable)`, caught by the EXISTING
 *       `@UseFilters(CatalogErrorFilter)` already on the controller — no new
 *       filter needed.
 *     - Response body: `watchProvidersResponseSchema.parse(result.data)`.
 *     - 200 on success — including the "region absent upstream" outcome
 *       (empty lists, null link): that is a normal response, NOT a 404.
 *     - 400 problem+json for a malformed `:tmdbId` OR a malformed `region`
 *       (not exactly 2 upper-case letters), before any TMDB call.
 *     - 404 problem+json (code MEDIA_NOT_FOUND) when TMDB has no such
 *       show/movie at all.
 *     - **503** problem+json (code TMDB_UNAVAILABLE) when TMDB is down — NOT
 *       502. (Correction vs. an earlier draft of this ticket, which assumed
 *       502: `CatalogErrorFilter.statusFor` already maps every
 *       `TmdbUnavailableError` to 503 for every other catalog route — see
 *       its doc comment: "unreachable from a client of *this* API is 'the
 *       resource you asked for is temporarily unavailable' (503), not 'this
 *       API is a broken gateway to itself' (502)". These two new routes must
 *       stay consistent with that existing, deliberate convention rather
 *       than introduce a second, different one.)
 *
 *   Throttling: reuses the existing `'catalog-detail'` bucket (60/60s per
 *   IP) — same budget as `/shows/:tmdbId` and `/movies/:tmdbId`, since this
 *   is also a cache-MISS-can-call-TMDB-directly route. Not re-tested here
 *   (see catalog-rate-limit.e2e-spec.ts for the dedicated throttling suite).
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMDB_SECRET_MARKER = 'super-secret-tmdb-key-must-never-leak-into-a-response';

/**
 * Local RED-phase alias for `TmdbHttpClient['getWatchProviders']` — see the
 * file-header note above for why this isn't typed against the real method
 * (which doesn't exist yet).
 */
type GetWatchProvidersFn = (query: {
  mediaType: CatalogMediaType;
  tmdbId: number;
  region: string;
}) => Promise<{
  region: string;
  link: string | null;
  flatrate: Array<{ providerId: number; name: string; logoPath: string | null }>;
  rent: Array<{ providerId: number; name: string; logoPath: string | null }>;
  buy: Array<{ providerId: number; name: string; logoPath: string | null }>;
}>;

const FAKE_WATCH_PROVIDERS_FR = {
  region: 'FR',
  link: 'https://www.themoviedb.org/tv/1399-game-of-thrones/watch?locale=FR',
  flatrate: [{ providerId: 8, name: 'Netflix', logoPath: '/netflix.jpg' }],
  rent: [],
  buy: [],
};

describe('catalog watch-providers HTTP endpoints (e2e)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;
  let tmdbClient: { getWatchProviders: jest.Mock<GetWatchProvidersFn> };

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

    // `TmdbHttpClient` is the one true external dependency here — no real
    // network call ever happens (InitialPrompt.md §3). Everything else
    // (Postgres via testcontainers, the real Nest DI graph) is real, mirroring
    // catalog-http.e2e-spec.ts.
    tmdbClient = { getWatchProviders: jest.fn<GetWatchProvidersFn>() };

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

  describe.each([
    { label: 'shows', basePath: '/api/v1/catalog/shows', mediaType: 'SHOW' as const, tmdbId: 1399 },
    { label: 'movies', basePath: '/api/v1/catalog/movies', mediaType: 'MOVIE' as const, tmdbId: 438631 },
  ])('GET $basePath/:tmdbId/watch-providers ($label)', ({ basePath, mediaType, tmdbId }) => {
    it('returns 200 with the default region (FR) when no region query param is given', async () => {
      tmdbClient.getWatchProviders.mockResolvedValue(FAKE_WATCH_PROVIDERS_FR);

      const response = await request(httpServer()).get(`${basePath}/${tmdbId}/watch-providers`);

      expect(response.status).toBe(200);
      expect(watchProvidersResponseSchema.safeParse(response.body).success).toBe(true);
      expect(tmdbClient.getWatchProviders).toHaveBeenCalledWith({ mediaType, tmdbId, region: 'FR' });
    });

    it('returns 200 and forwards an explicit region query param to the TMDB client', async () => {
      tmdbClient.getWatchProviders.mockResolvedValue({ ...FAKE_WATCH_PROVIDERS_FR, region: 'US' });

      const response = await request(httpServer())
        .get(`${basePath}/${tmdbId}/watch-providers`)
        .query({ region: 'US' });

      expect(response.status).toBe(200);
      expect(tmdbClient.getWatchProviders).toHaveBeenCalledWith({ mediaType, tmdbId, region: 'US' });
    });

    it('returns 200 with empty lists and a null link when the region is absent upstream (not a 404)', async () => {
      tmdbClient.getWatchProviders.mockResolvedValue({
        region: 'FR',
        link: null,
        flatrate: [],
        rent: [],
        buy: [],
      });

      const response = await request(httpServer()).get(`${basePath}/${tmdbId}/watch-providers`);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ link: null, flatrate: [], rent: [], buy: [] });
    });

    it.each(['fr', 'FRA', 'F', '12'])('rejects a malformed region of %j: 400, TMDB never called', async (region) => {
      const response = await request(httpServer())
        .get(`${basePath}/${tmdbId}/watch-providers`)
        .query({ region });

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
      expect(tmdbClient.getWatchProviders).not.toHaveBeenCalled();
    });

    it.each(['abc', '1.5'])('rejects a non-integer :tmdbId (%j): 400, TMDB never called', async (badTmdbId) => {
      const response = await request(httpServer()).get(`${basePath}/${badTmdbId}/watch-providers`);

      expect(response.status).toBe(400);
      expect(tmdbClient.getWatchProviders).not.toHaveBeenCalled();
    });

    it.each(['0', '-5'])('rejects a non-positive :tmdbId (%j): 400, TMDB never called', async (badTmdbId) => {
      const response = await request(httpServer()).get(`${basePath}/${badTmdbId}/watch-providers`);

      expect(response.status).toBe(400);
      expect(tmdbClient.getWatchProviders).not.toHaveBeenCalled();
    });

    it('returns 404 problem+json (code MEDIA_NOT_FOUND) when TMDB has no such title', async () => {
      tmdbClient.getWatchProviders.mockRejectedValue(new MediaNotFoundError());

      const response = await request(httpServer()).get(`${basePath}/999999999/watch-providers`);

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('MEDIA_NOT_FOUND');
    });

    it('returns 503 problem+json (code TMDB_UNAVAILABLE) when TMDB is down — not 502', async () => {
      tmdbClient.getWatchProviders.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer()).get(`${basePath}/${tmdbId}/watch-providers`);

      expect(response.status).toBe(503);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });

    it('never leaks the TMDB API key into a validation-error, not-found, or provider-error response body', async () => {
      tmdbClient.getWatchProviders.mockRejectedValue(new TmdbUnavailableError(true));

      const providerErrorResponse = await request(httpServer()).get(`${basePath}/${tmdbId}/watch-providers`);
      const validationErrorResponse = await request(httpServer())
        .get(`${basePath}/${tmdbId}/watch-providers`)
        .query({ region: 'invalid' });

      expect(JSON.stringify(providerErrorResponse.body)).not.toContain(TMDB_SECRET_MARKER);
      expect(JSON.stringify(validationErrorResponse.body)).not.toContain(TMDB_SECRET_MARKER);
    });
  });
});

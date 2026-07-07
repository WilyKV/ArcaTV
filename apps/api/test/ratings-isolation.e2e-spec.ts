import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AccessTokenResponse, ProblemDetails, RatingResponse, ListRatingsResponse } from '@bingelog/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — PRIORITY MAX (OWASP A01: Broken Access
 * Control / IDOR-BOLA) — ADR-0009, OBLIGATOIRE per the task brief.
 * ============================================================================
 * Mirrors apps/api/test/tracking-isolation.e2e-spec.ts /
 * favorites-isolation.e2e-spec.ts / lists-isolation.e2e-spec.ts EXACTLY: the
 * single most important test file in the `ratings` module's RED suite. Locks
 * in the "strict isolation" decision: EVERY ratings route scopes its query by
 * the authenticated `@CurrentUser()` userId, and accessing (read, write, or
 * delete) another user's `Rating` ALWAYS answers 404 — never 403.
 *
 * Required to go GREEN:
 *   - `RatingsModule` mounted in `AppModule`, `RatingsController` WITHOUT
 *     `@Public()` (protected by the global `JwtAuthGuard` by default).
 *   - Every route scopes its Prisma query by userId at the repository layer
 *     (`findById(ratingId, userId)`, never a bare `findById(ratingId)`
 *     followed by an in-controller ownership `if`).
 *   - `RatingsErrorFilter` maps `RatingNotFoundError` to 404 (see
 *     ratings-error.filter.spec.ts).
 *
 * ROUTE × ISOLATION MATRIX asserted below (userId always from the JWT, never
 * the body/query/path):
 *
 *   Route                                          | no token | B on A's id
 *   ------------------------------------------------|----------|------------
 *   GET    /api/v1/ratings                          |   401    |  200 (never contains A's ratings)
 *   GET    /api/v1/ratings/:ratingId                |   401    |    404
 *   DELETE /api/v1/ratings/:ratingId                |   401    |    404
 *   POST   /api/v1/ratings                          |   401    |    (n/a — creates B's own rating)
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID = 5501;

describe('ratings isolation (e2e) — strict per-user scoping, 404 not 403', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('bingelog_test')
      .withUsername('bingelog')
      .withPassword('bingelog')
      .start();

    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = 'test-access-secret-not-used-in-production';
    process.env['TMDB_API_KEY'] = 'ratings-isolation-suite-key';

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TmdbHttpClient)
      .useValue({
        searchByTitle: () => Promise.resolve({ page: 1, totalPages: 0, totalResults: 0, results: [] }),
        getShowDetails: (tmdbId: number) =>
          Promise.resolve({
            show: {
              tmdbId,
              tvdbId: null,
              imdbId: null,
              title: 'Isolation Test Show',
              originalTitle: null,
              overview: null,
              posterPath: null,
              firstAirDate: null,
            },
            seasons: [
              {
                season: { tmdbId: null, seasonNumber: 1, title: 'Season 1', overview: null, posterPath: null, airDate: null },
                episodes: [
                  { tmdbId: null, episodeNumber: 1, title: 'Pilot', overview: null, airDate: null, runtimeMinutes: null },
                ],
              },
            ],
          }),
        getMovieDetails: (tmdbId: number) =>
          Promise.resolve({
            tmdbId,
            imdbId: null,
            title: 'Isolation Test Movie',
            originalTitle: null,
            overview: null,
            posterPath: null,
            releaseDate: null,
            runtimeMinutes: null,
          }),
        findByExternalId: () => Promise.resolve(null),
      })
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

  function httpServer(): Parameters<typeof request>[0] {
    return app.getHttpServer() as Parameters<typeof request>[0];
  }

  async function registerAndLogin(email: string): Promise<{ accessToken: string; userId: string }> {
    await request(httpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: STRONG_PASSWORD, displayName: 'Isolation Test User' })
      .expect(201);
    const loginResponse = await request(httpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: STRONG_PASSWORD })
      .expect(200);
    const body = loginResponse.body as AccessTokenResponse;

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { accessToken: body.accessToken, userId: user.id };
  }

  function authed(accessToken: string): { Authorization: string } {
    return { Authorization: `Bearer ${accessToken}` };
  }

  describe('fully set up scenario: A rates a show, B tries everything against A\'s rating id', () => {
    let tokenA: string;
    let tokenB: string;
    let ratingIdA: string;

    beforeAll(async () => {
      const userA = await registerAndLogin('ratings-isolation-user-a@bingelog.test');
      const userB = await registerAndLogin('ratings-isolation-user-b@bingelog.test');
      tokenA = userA.accessToken;
      tokenB = userB.accessToken;

      const createResponse = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed(tokenA))
        .send({ targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9 })
        .expect(201);
      ratingIdA = (createResponse.body as RatingResponse).id;
    });

    it("returns 404 (not 403) when B reads A's rating by id", async () => {
      const response = await request(httpServer()).get(`/api/v1/ratings/${ratingIdA}`).set(authed(tokenB));

      expect(response.status).toBe(404);
      expect(response.status).not.toBe(403);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('RATING_NOT_FOUND');
    });

    it("returns 404 (not 403) when B tries to DELETE A's rating", async () => {
      const response = await request(httpServer()).delete(`/api/v1/ratings/${ratingIdA}`).set(authed(tokenB));

      expect(response.status).toBe(404);
    });

    it("does NOT delete A's rating when B's DELETE attempt is rejected (A can still read it afterwards)", async () => {
      await request(httpServer()).delete(`/api/v1/ratings/${ratingIdA}`).set(authed(tokenB));

      await request(httpServer()).get(`/api/v1/ratings/${ratingIdA}`).set(authed(tokenA)).expect(200);
    });

    it("B's own ratings list never contains A's rating", async () => {
      const response = await request(httpServer()).get('/api/v1/ratings').set(authed(tokenB)).expect(200);

      const body = response.body as ListRatingsResponse;
      expect(body.items.some((item) => item.id === ratingIdA)).toBe(false);
    });

    it("A's own ratings list DOES contain A's rating (sanity check the isolation isn't just hiding everything)", async () => {
      const response = await request(httpServer()).get('/api/v1/ratings').set(authed(tokenA)).expect(200);

      const body = response.body as ListRatingsResponse;
      expect(body.items.some((item) => item.id === ratingIdA)).toBe(true);
    });

    it("returns 404 RATING_NOT_FOUND (never 403, never A's rating) when B queries GET /api/v1/ratings/by-target for the same show A rated", async () => {
      const response = await request(httpServer())
        .get('/api/v1/ratings/by-target')
        .query({ targetType: 'show', tmdbId: SHOW_TMDB_ID })
        .set(authed(tokenB));

      expect(response.status).toBe(404);
      expect(response.status).not.toBe(403);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('RATING_NOT_FOUND');
      expect((response.body as { id?: string }).id).not.toBe(ratingIdA);
      expect((response.body as { score?: number }).score).toBeUndefined();
    });

    it("B rating the SAME show (shared catalog data) creates B's OWN independent rating, never overwriting A's", async () => {
      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed(tokenB))
        .send({ targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 2 })
        .expect(201);

      const bRatingId = (response.body as RatingResponse).id;
      expect(bRatingId).not.toBe(ratingIdA);

      const aRatingAfter = await request(httpServer()).get(`/api/v1/ratings/${ratingIdA}`).set(authed(tokenA)).expect(200);
      expect((aRatingAfter.body as RatingResponse).score).toBe(9);
    });
  });

  describe('no Authorization header at all: every ratings route answers 401, never leaking whether the id exists', () => {
    const arbitraryId = '00000000-0000-7000-8000-000000000000';

    type UnauthenticatedRouteCase = ['get' | 'post' | 'delete', string];

    const unauthenticatedRouteCases: UnauthenticatedRouteCase[] = [
      ['get', '/api/v1/ratings'],
      ['get', `/api/v1/ratings/${arbitraryId}`],
      ['get', '/api/v1/ratings/by-target?targetType=movie&tmdbId=1'],
      ['post', '/api/v1/ratings'],
      ['delete', `/api/v1/ratings/${arbitraryId}`],
    ];

    it.each(unauthenticatedRouteCases)('%s %s returns 401 with no token', async (method, url) => {
      const response = await request(httpServer())[method](url);

      expect(response.status).toBe(401);
      expect(response.headers['content-type']).toContain('application/problem+json');
    });
  });
});

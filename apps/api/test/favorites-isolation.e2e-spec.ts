import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AccessTokenResponse, FavoriteResponse, ListFavoritesResponse, ProblemDetails } from '@bingelog/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — PRIORITY MAX (OWASP A01: Broken Access
 * Control / IDOR-BOLA, ADR-0009)
 * ============================================================================
 * This is the single most important test file in the `favorites` module's
 * RED suite. It locks in the "strict isolation" decision: EVERY favorites
 * route scopes its query by the authenticated `@CurrentUser()` userId, and
 * accessing (read or delete) another user's `Favorite` ALWAYS answers 404 —
 * never 403.
 *
 * Required to go GREEN:
 *   - `FavoritesModule` mounted in `AppModule`, `FavoritesController` WITHOUT
 *     `@Public()` (protected by the global `JwtAuthGuard` by default).
 *   - Every route below scopes its Prisma query by userId.
 *   - `FavoritesErrorFilter` maps `FavoriteNotFoundError` to 404.
 *
 * ROUTE × ISOLATION MATRIX asserted below (userId always from the JWT, never
 * the body/query/path):
 *
 *   Route                            | no token | B on A's id
 *   ----------------------------------|----------|------------
 *   GET    /api/v1/favorites          |   401    |  200 (never contains A's favorites)
 *   DELETE /api/v1/favorites/:id      |   401    |    404
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID = 5501;

describe('favorites isolation (e2e) — strict per-user scoping, 404 not 403', () => {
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
    process.env['TMDB_API_KEY'] = 'favorites-isolation-suite-key';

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
              title: 'Isolation Test Favorite Show',
              originalTitle: null,
              overview: null,
              posterPath: null,
              firstAirDate: null,
            },
            seasons: [],
          }),
        getMovieDetails: () =>
          Promise.resolve({
            tmdbId: 6501,
            imdbId: null,
            title: 'Isolation Test Favorite Movie',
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

  describe("fully set up scenario: A favorites a show, B tries everything against A's favorite id", () => {
    let tokenA: string;
    let tokenB: string;
    let favoriteIdA: string;

    beforeAll(async () => {
      const userA = await registerAndLogin('favorites-isolation-user-a@bingelog.test');
      const userB = await registerAndLogin('favorites-isolation-user-b@bingelog.test');
      tokenA = userA.accessToken;
      tokenB = userB.accessToken;

      const createResponse = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed(tokenA))
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' })
        .expect(201);
      favoriteIdA = (createResponse.body as FavoriteResponse).id;
    });

    it("returns 404 (not 403) when B tries to DELETE A's favorite", async () => {
      const response = await request(httpServer()).delete(`/api/v1/favorites/${favoriteIdA}`).set(authed(tokenB));

      expect(response.status).toBe(404);
      expect(response.status).not.toBe(403);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('FAVORITE_NOT_FOUND');
    });

    it("does NOT delete A's favorite when B's DELETE attempt is rejected (A can still see it afterwards)", async () => {
      await request(httpServer()).delete(`/api/v1/favorites/${favoriteIdA}`).set(authed(tokenB));

      const listResponse = await request(httpServer()).get('/api/v1/favorites').set(authed(tokenA)).expect(200);

      const body = listResponse.body as ListFavoritesResponse;
      expect(body.items.some((item) => item.id === favoriteIdA)).toBe(true);
    });

    it("B's own favorites list never contains A's favorite", async () => {
      const response = await request(httpServer()).get('/api/v1/favorites').set(authed(tokenB)).expect(200);

      const body = response.body as ListFavoritesResponse;
      expect(body.items.some((item) => item.id === favoriteIdA)).toBe(false);
    });

    it("A's own favorites list DOES contain A's favorite (sanity check the isolation isn't just hiding everything)", async () => {
      const response = await request(httpServer()).get('/api/v1/favorites').set(authed(tokenA)).expect(200);

      const body = response.body as ListFavoritesResponse;
      expect(body.items.some((item) => item.id === favoriteIdA)).toBe(true);
    });
  });

  describe('no Authorization header at all: every favorites route answers 401, never leaking whether the id exists', () => {
    const arbitraryId = '00000000-0000-7000-8000-000000000000';

    type UnauthenticatedRouteCase = ['get' | 'post' | 'delete', string];

    const unauthenticatedRouteCases: UnauthenticatedRouteCase[] = [
      ['get', '/api/v1/favorites'],
      ['post', '/api/v1/favorites'],
      ['delete', `/api/v1/favorites/${arbitraryId}`],
    ];

    it.each(unauthenticatedRouteCases)('%s %s returns 401 with no token', async (method, url) => {
      const response = await request(httpServer())[method](url);

      expect(response.status).toBe(401);
      expect(response.headers['content-type']).toContain('application/problem+json');
    });
  });
});

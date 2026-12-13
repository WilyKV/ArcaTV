import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AccessTokenResponse, ProblemDetails } from '@arcatv/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { configureSecurityHeaders } from '../src/common/security/security-headers.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';
import { ProtectedDemoModule } from './fixtures/protected-demo.controller.js';

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER
// ============================================================================
// This whole file is RED until:
//   1. apps/api/src/common/auth/{public.decorator,current-user.decorator,
//      jwt-auth.guard}.ts exist (see their respective *.spec.ts files for the
//      exact expected contract of each).
//   2. `JwtAuthGuard` is registered GLOBALLY in apps/api/src/app.module.ts:
//        providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }]
//      (import `APP_GUARD` from '@nestjs/core').
//   3. EVERY one of these EXISTING routes is marked `@Public()` — this is the
//      retro-compatibility requirement this file exists to lock in:
//        - HealthController                      GET  /health
//        - AccountController (class-level)        POST /auth/register
//                                                  POST /auth/login
//                                                  POST /auth/refresh
//                                                  POST /auth/logout
//        - CatalogController (class-level)        GET  /catalog/search
//                                                  GET  /catalog/shows/:tmdbId
//                                                  GET  /catalog/movies/:tmdbId
//   4. Any NEW route that is NOT marked @Public() is protected by default —
//      demonstrated below against `ProtectedDemoModule`, a test-only fixture
//      (test/fixtures/protected-demo.controller.ts) standing in for a future
//      real route (e.g. tracking) so this suite doesn't need to wait on that
//      module to exist to prove the guard's fail-closed default.
//
// ROUTE × TOKEN MATRIX asserted by this file (also see the parent task's
// hand-off notes for the same table):
//
//   Route                                | no token | invalid/expired token | valid token
//   --------------------------------------|----------|-----------------------|------------
//   GET  /api/v1/health                   |   200    |          200          |    200
//   POST /api/v1/auth/register            |   201    |          201          |    201
//   POST /api/v1/auth/login               |   200*   |          200*         |    200*
//   POST /api/v1/auth/refresh             |   200**  |          200**        |    200**
//   POST /api/v1/auth/logout              |   200**  |          200**        |    200**
//   GET  /api/v1/catalog/search           |   200    |          200          |    200
//   GET  /api/v1/catalog/shows/:tmdbId    |   200    |          200          |    200
//   GET  /api/v1/catalog/movies/:tmdbId   |   200    |          200          |    200
//   GET  /api/v1/demo/public              |   200    |          200          |    200
//   GET  /api/v1/demo/protected           |   401    |          401          |    200
//
//   * with valid credentials in the body — login's own business logic, not
//     the guard, decides its status; the point asserted here is that the
//     GUARD never blocks it regardless of any Authorization header.
//   ** authenticates via the `refresh_token` cookie, never a bearer token —
//      an Authorization header (or its absence) must have zero effect here.
// ============================================================================

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_JWT_SECRET = 'test-access-secret-not-used-in-production';
const STRONG_PASSWORD = 'Correct-Horse-9!';

function extractCookie(response: request.Response, cookieName: string): string | undefined {
  const rawCookies = response.headers['set-cookie'] as unknown as string[] | undefined;
  return rawCookies?.find((cookie) => cookie.startsWith(`${cookieName}=`));
}

describe('global JwtAuthGuard (e2e)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('arcatv_test')
      .withUsername('arcatv')
      .withPassword('arcatv')
      .start();

    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = TEST_JWT_SECRET;

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // `ProtectedDemoModule` is mounted ALONGSIDE `AppModule` — see that
    // fixture's doc comment for why an `APP_GUARD`-registered guard governs
    // it too, exactly as it governs every real controller.
    //
    // `TmdbHttpClient` is overridden with a stub (mirrors
    // catalog-http.e2e-spec.ts) purely so the public-catalog-routes
    // non-regression assertions below don't depend on a real network call —
    // this suite is about the GUARD, not catalog behavior (already covered
    // by catalog-http.e2e-spec.ts).
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule, ProtectedDemoModule],
    })
      .overrideProvider(TmdbHttpClient)
      .useValue({
        searchByTitle: () =>
          Promise.resolve({ page: 1, totalPages: 0, totalResults: 0, results: [] }),
        getShowDetails: () =>
          Promise.resolve({
            show: {
              tmdbId: 1399,
              tvdbId: null,
              imdbId: null,
              title: 'Game of Thrones',
              originalTitle: null,
              overview: null,
              posterPath: null,
              firstAirDate: null,
            },
            seasons: [],
          }),
        getMovieDetails: () =>
          Promise.resolve({
            tmdbId: 438631,
            imdbId: null,
            title: 'Dune',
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
    configureSecurityHeaders(app);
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

  /** Signs a token with the same secret and initial session version as the app. */
  function signValidToken(userId: string): string {
    return new JwtService().sign({ sub: userId, sessionVersion: 0 }, { secret: TEST_JWT_SECRET, expiresIn: 900 });
  }

  /** Already-expired: negative `expiresIn` backdates `exp` before `iat`. */
  function signExpiredToken(userId: string): string {
    return new JwtService().sign({ sub: userId }, { secret: TEST_JWT_SECRET, expiresIn: -10 });
  }

  /** Valid shape, wrong secret — must fail signature verification. */
  function signTokenWithWrongSecret(userId: string): string {
    return new JwtService().sign({ sub: userId }, { secret: 'not-the-real-secret', expiresIn: 900 });
  }

  /** Valid secret, disallowed algorithm — the guard restricts to HS256. */
  function signTokenWithDisallowedAlgorithm(userId: string): string {
    return new JwtService().sign(
      { sub: userId },
      { secret: TEST_JWT_SECRET, expiresIn: 900, algorithm: 'HS384' },
    );
  }

  async function registerAndLogin(email: string): Promise<{ accessToken: string; userId: string }> {
    await request(httpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: STRONG_PASSWORD, displayName: 'Auth Guard Test User' })
      .expect(201);
    const loginResponse = await request(httpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: STRONG_PASSWORD })
      .expect(200);
    const body = loginResponse.body as AccessTokenResponse;

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { accessToken: body.accessToken, userId: user.id };
  }

  // --------------------------------------------------------------------------
  // Fail-closed default: a route with NO @Public() decorator.
  // --------------------------------------------------------------------------
  describe('fail-closed default (a route without @Public())', () => {
    it('rejects GET /api/v1/demo/protected with a 401 problem+json when no Authorization header is sent', async () => {
      const response = await request(httpServer()).get('/api/v1/demo/protected');

      expect(response.status).toBe(401);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.status).toBe(401);
    });

    it('rejects with a 401 when the Authorization header has no Bearer scheme', async () => {
      const response = await request(httpServer())
        .get('/api/v1/demo/protected')
        .set('Authorization', 'Basic dXNlcjpwYXNz');

      expect(response.status).toBe(401);
    });

    it('rejects with a 401 when the bearer token is signed with the wrong secret (invalid signature)', async () => {
      const response = await request(httpServer())
        .get('/api/v1/demo/protected')
        .set('Authorization', `Bearer ${signTokenWithWrongSecret('someone')}`);

      expect(response.status).toBe(401);
    });

    it('rejects with a 401 when the bearer token is expired', async () => {
      const response = await request(httpServer())
        .get('/api/v1/demo/protected')
        .set('Authorization', `Bearer ${signExpiredToken('someone')}`);

      expect(response.status).toBe(401);
    });

    it('rejects with a 401 when the bearer token uses a disallowed algorithm (HS384 instead of HS256)', async () => {
      const response = await request(httpServer())
        .get('/api/v1/demo/protected')
        .set('Authorization', `Bearer ${signTokenWithDisallowedAlgorithm('someone')}`);

      expect(response.status).toBe(401);
    });

    it('rejects with a 401 when the Authorization value is not JWT-shaped at all', async () => {
      const response = await request(httpServer())
        .get('/api/v1/demo/protected')
        .set('Authorization', 'Bearer this-is-not-a-jwt');

      expect(response.status).toBe(401);
    });

    it('allows the request (200) with a genuinely valid access token, threading the userId through @CurrentUser()', async () => {
      const { accessToken, userId } = await registerAndLogin('demo-protected-valid-token@arcatv.test');

      const response = await request(httpServer())
        .get('/api/v1/demo/protected')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ userId });
    });

    it('allows GET /api/v1/demo/public with no token at all (an explicit @Public() route unrelated to health/auth/catalog)', async () => {
      const response = await request(httpServer()).get('/api/v1/demo/public');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ok: true });
    });

    it('rejects a correctly signed token for an account that does not exist', async () => {
      const response = await request(httpServer())
        .get('/api/v1/demo/protected')
        .set('Authorization', `Bearer ${signValidToken(randomUUID())}`);

      expect(response.status).toBe(401);
    });
  });

  // --------------------------------------------------------------------------
  // Non-regression: every pre-existing public route must remain reachable
  // with NO Authorization header at all, once the global guard is wired in.
  // --------------------------------------------------------------------------
  describe('non-regression: pre-existing public routes stay public with no Authorization header', () => {
    it('GET /api/v1/health still returns 200 with no token', async () => {
      const response = await request(httpServer()).get('/api/v1/health');

      expect(response.status).toBe(200);
    });

    it('POST /api/v1/auth/register still returns 201 with no token', async () => {
      const response = await request(httpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'no-regression-register@arcatv.test',
          password: STRONG_PASSWORD,
          displayName: 'No Regression',
        });

      expect(response.status).toBe(201);
    });

    it('POST /api/v1/auth/login still returns 200 with no token, for valid credentials', async () => {
      await request(httpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'no-regression-login@arcatv.test',
          password: STRONG_PASSWORD,
          displayName: 'No Regression',
        });

      const response = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'no-regression-login@arcatv.test', password: STRONG_PASSWORD });

      expect(response.status).toBe(200);
    });

    it('POST /api/v1/auth/refresh still works via cookie only, with no Authorization header', async () => {
      const email = 'no-regression-refresh@arcatv.test';
      await request(httpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: STRONG_PASSWORD, displayName: 'No Regression' });
      const loginResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD });
      const refreshCookie = extractCookie(loginResponse, 'refresh_token');

      const response = await request(httpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie ?? '');

      expect(response.status).toBe(200);
    });

    it('POST /api/v1/auth/logout still works via cookie only, with no Authorization header', async () => {
      const email = 'no-regression-logout@arcatv.test';
      await request(httpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: STRONG_PASSWORD, displayName: 'No Regression' });
      const loginResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD });
      const refreshCookie = extractCookie(loginResponse, 'refresh_token');

      const response = await request(httpServer())
        .post('/api/v1/auth/logout')
        .set('Cookie', refreshCookie ?? '');

      expect([200, 204]).toContain(response.status);
    });

    it('GET /api/v1/catalog/search still returns 200 with no token', async () => {
      const response = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'Dune' });

      expect(response.status).toBe(200);
    });

    it('requires an authenticated account to look up a title from a private history', async () => {
      const body = { query: 'Dune' };
      await request(httpServer()).post('/api/v1/catalog/history-search').send(body).expect(401);
      const { accessToken } = await registerAndLogin('private-history-lookup@arcatv.test');
      await request(httpServer()).post('/api/v1/catalog/history-search')
        .set('Authorization', `Bearer ${accessToken}`).send(body).expect(200);
    });

    it('GET /api/v1/catalog/shows/:tmdbId still returns 200 with no token', async () => {
      const response = await request(httpServer()).get('/api/v1/catalog/shows/1399');

      expect(response.status).toBe(200);
    });

    it('GET /api/v1/catalog/movies/:tmdbId still returns 200 with no token', async () => {
      const response = await request(httpServer()).get('/api/v1/catalog/movies/438631');

      expect(response.status).toBe(200);
    });
  });

  // --------------------------------------------------------------------------
  // The guard adds security — it must never relax anything already in place
  // (headers, RFC 7807 shape) on either a public or a protected route.
  // --------------------------------------------------------------------------
  describe('the guard is purely additive: it does not relax existing security', () => {
    it('a 401 from the guard is still RFC 7807 problem+json, exactly like every other error', async () => {
      const response = await request(httpServer()).get('/api/v1/demo/protected');

      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(typeof body.title).toBe('string');
      expect(body.status).toBe(401);
      expect(body.instance).toBe('/api/v1/demo/protected');
    });

    it('a 401 response never leaks the configured JWT_ACCESS_SECRET', async () => {
      const response = await request(httpServer()).get('/api/v1/demo/protected');

      expect(JSON.stringify(response.body)).not.toContain(TEST_JWT_SECRET);
    });

    it('security headers (e.g. nosniff) are still present on a 401 guard rejection', async () => {
      const response = await request(httpServer()).get('/api/v1/demo/protected');

      expect(response.headers['x-content-type-options']).toBe('nosniff');
    });
  });
});

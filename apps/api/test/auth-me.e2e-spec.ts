import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { ZodValidationPipe } from 'nestjs-zod';
import { meResponseSchema, type AccessTokenResponse, type ProblemDetails } from '@bingelog/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { configureSecurityHeaders } from '../src/common/security/security-headers.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER
// ============================================================================
// This whole file is RED until:
//   1. `meResponseSchema`/`MeResponse` exist in packages/shared (see
//      packages/shared/tests/auth.contract.spec.ts, `describe('meResponseSchema')`).
//   2. `GetMeUseCase` + its repository port exist (see
//      apps/api/src/account/application/use-cases/get-me.use-case.spec.ts) and
//      `PrismaUserRepository` gains a `findById(userId): Promise<PublicUser | null>`
//      method (soft-delete-filtered, like the existing `findByEmail`).
//   3. `AccountController` gains a `GET me` handler:
//        @Get('me')
//        async me(@CurrentUser() userId: string): Promise<MeResponse> {
//          const user = await this.getMeUseCase.execute(userId);
//          return meResponseSchema.parse(user);
//        }
//   4. `@Public()` moves from the CLASS level to each of the four EXISTING
//      handlers (register/login/refresh/logout) individually — the new `me`
//      handler must be left WITHOUT `@Public()` so it falls through to the
//      global fail-closed `JwtAuthGuard` (see apps/api/test/auth-guard.e2e-spec.ts
//      for the guard's own, already-green, contract). Forgetting step 4 makes
//      `me` silently inherit public/unauthenticated status — the tests below
//      in the "without an Authorization header" / "with a malformed/invalid
//      Bearer token" blocks are exactly what catches that regression.
//   5. `UserNotFoundError` (apps/api/src/account/domain/errors.ts) is mapped
//      to an HTTP status by `AccountErrorFilter` (its `@Catch(...)` list must
//      include it) — not exercised by THIS file (that scenario lives in
//      get-me.use-case.spec.ts), but required for the 200-path wiring here to
//      even compile/run against a real app.
// ============================================================================

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_JWT_SECRET = 'test-access-secret-not-used-in-production';
const STRONG_PASSWORD = 'Correct-Horse-9!';

describe('GET /api/v1/auth/me (e2e)', () => {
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
    process.env['JWT_ACCESS_SECRET'] = TEST_JWT_SECRET;

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // `TmdbHttpClient` is overridden with a stub purely so this suite never
    // depends on a real network call — it is about GET /auth/me, not catalog
    // behavior (mirrors apps/api/test/auth-guard.e2e-spec.ts).
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(TmdbHttpClient)
      .useValue({
        searchByTitle: () =>
          Promise.resolve({ page: 1, totalPages: 0, totalResults: 0, results: [] }),
        getShowDetails: () => Promise.reject(new Error('not used by this suite')),
        getMovieDetails: () => Promise.reject(new Error('not used by this suite')),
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

  /** Valid secret, disallowed algorithm — mirrors auth-guard.e2e-spec.ts. */
  function signTokenWithWrongSecret(userId: string): string {
    return new JwtService().sign({ sub: userId }, { secret: 'not-the-real-secret', expiresIn: 900 });
  }

  async function registerAndLogin(
    email: string,
    displayName: string,
  ): Promise<{ accessToken: string }> {
    await request(httpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: STRONG_PASSWORD, displayName })
      .expect(201);
    const loginResponse = await request(httpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: STRONG_PASSWORD })
      .expect(200);
    const body = loginResponse.body as AccessTokenResponse;

    return { accessToken: body.accessToken };
  }

  // --------------------------------------------------------------------------
  // No Authorization header at all.
  // --------------------------------------------------------------------------
  describe('without an Authorization header', () => {
    it('rejects with a 401 problem+json, never leaking any user information', async () => {
      const response = await request(httpServer()).get('/api/v1/auth/me');

      expect(response.status).toBe(401);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.status).toBe(401);
      expect(response.body).not.toHaveProperty('email');
      expect(response.body).not.toHaveProperty('displayName');
    });
  });

  // --------------------------------------------------------------------------
  // Present, but invalid/malformed Bearer credentials.
  // --------------------------------------------------------------------------
  describe('with a malformed or invalid Bearer token', () => {
    it('rejects with a 401 when the Authorization header has no Bearer scheme', async () => {
      const response = await request(httpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Basic dXNlcjpwYXNz');

      expect(response.status).toBe(401);
    });

    it('rejects with a 401 when the bearer token is signed with the wrong secret', async () => {
      const response = await request(httpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${signTokenWithWrongSecret('someone')}`);

      expect(response.status).toBe(401);
    });

    it('rejects with a 401 when the Authorization value is not JWT-shaped at all', async () => {
      const response = await request(httpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer this-is-not-a-jwt');

      expect(response.status).toBe(401);
    });
  });

  // --------------------------------------------------------------------------
  // A genuinely valid access token, obtained via a real register + login.
  // --------------------------------------------------------------------------
  describe('with a valid access token', () => {
    it('returns 200 with exactly the registered user, matching meResponseSchema and no sensitive fields', async () => {
      const email = 'me-valid-token@bingelog.test';
      const displayName = 'Me Endpoint User';
      const { accessToken } = await registerAndLogin(email, displayName);

      const response = await request(httpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(response.status).toBe(200);

      // Throws (failing this test) if the body doesn't match the exact
      // public shape — including `.strict()` rejecting any extra field.
      const parsed = meResponseSchema.parse(response.body);
      expect(parsed.email).toBe(email);
      expect(parsed.displayName).toBe(displayName);
      expect(typeof parsed.id).toBe('string');
      expect(typeof parsed.createdAt).toBe('string');

      expect(response.body).not.toHaveProperty('passwordHash');
      expect(response.body).not.toHaveProperty('password');
      expect(response.body).not.toHaveProperty('failedAttempts');
      expect(response.body).not.toHaveProperty('lockedUntil');
      expect(JSON.stringify(response.body)).not.toContain(STRONG_PASSWORD);
    });

    it('resolves the user identified by the token\'s sub claim, not just "some" user', async () => {
      const firstEmail = 'me-first-user@bingelog.test';
      const secondEmail = 'me-second-user@bingelog.test';
      await registerAndLogin(firstEmail, 'First User');
      const { accessToken: secondAccessToken } = await registerAndLogin(
        secondEmail,
        'Second User',
      );

      const response = await request(httpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${secondAccessToken}`);

      expect(response.status).toBe(200);
      const parsed = meResponseSchema.parse(response.body);
      expect(parsed.email).toBe(secondEmail);
      expect(parsed.email).not.toBe(firstEmail);
    });
  });

  // --------------------------------------------------------------------------
  // Non-regression: register/login must remain reachable with NO
  // Authorization header — guards against the dev leaving @Public() at the
  // class level (which would make it harmless) or, conversely, deleting it
  // from these routes while moving it to route-level for `me`.
  // --------------------------------------------------------------------------
  describe('non-regression: pre-existing public auth routes stay public', () => {
    it('POST /api/v1/auth/register still returns 201 with no Authorization header', async () => {
      const response = await request(httpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'me-suite-no-regression-register@bingelog.test',
          password: STRONG_PASSWORD,
          displayName: 'No Regression',
        });

      expect(response.status).toBe(201);
    });

    it('POST /api/v1/auth/login still returns 200 with no Authorization header for valid credentials', async () => {
      const email = 'me-suite-no-regression-login@bingelog.test';
      await request(httpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: STRONG_PASSWORD, displayName: 'No Regression' });

      const response = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD });

      expect(response.status).toBe(200);
    });
  });
});

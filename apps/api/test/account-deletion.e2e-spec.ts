import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  registerResponseSchema,
  type AccessTokenResponse,
  type ProblemDetails,
  type RegisterResponse,
} from '@bingelog/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER
// ============================================================================
// This whole file is RED until:
//   1. `deleteAccountRequestSchema`/`DeleteAccountRequest` exist in
//      packages/shared (see packages/shared/tests/auth.contract.spec.ts,
//      `describe('deleteAccountRequestSchema')`).
//   2. `DeleteAccountUseCase` exists (see
//      apps/api/src/account/application/use-cases/delete-account.use-case.spec.ts)
//      and `PrismaUserRepository` gains:
//        - `findCredentialsById(userId): Promise<{ id: string; passwordHash: string } | null>`
//          (soft-delete-filtered like `findByEmail`/`findById`)
//        - `deleteById(userId): Promise<void>`, backed by a HARD
//          `prisma.user.delete({ where: { id: userId } })` — every relation
//          owning a FK to `User` is `onDelete: Cascade` in schema.prisma
//          (RefreshToken, TrackedItem, EpisodeWatch, Rating, List, Favorite,
//          ImportJob — ListItem/ImportRecord cascade transitively through
//          List/ImportJob), so this single delete purges everything.
//   3. `AccountController` gains a `DELETE me` handler, PROTECTED (no
//      `@Public()`, so it falls through to the global JwtAuthGuard exactly
//      like `me`), reading `@CurrentUser() userId` + a
//      `DeleteAccountRequestDto` (createZodDto(deleteAccountRequestSchema))
//      body + `@Res({ passthrough: true }) response`, calling
//      `DeleteAccountUseCase.execute(userId, body.password)`, then clearing
//      the `refresh_token` cookie the same way `logout` already does
//      (`response.clearCookie(REFRESH_TOKEN_COOKIE, clearCookieOptions)`),
//      then responding 204 No Content (`@HttpCode(HttpStatus.NO_CONTENT)`).
//   4. No filter change is required: `AccountErrorFilter` already `@Catch`es
//      both `InvalidCredentialsError` and `UserNotFoundError` (pre-existing),
//      mapping both to 401.
// ============================================================================

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const PURGE_TEST_SHOW_TMDB_ID = 9001;

describe('DELETE /api/v1/auth/me (e2e)', () => {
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
    process.env['TMDB_API_KEY'] = 'account-deletion-suite-key';

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // `TmdbHttpClient` is stubbed purely so the "cascade purge" scenario's
    // POST /favorites call never depends on a real network call — this suite
    // is about account deletion, not catalog behavior (mirrors
    // favorites-http.e2e-spec.ts / auth-me.e2e-spec.ts).
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(TmdbHttpClient)
      .useValue({
        searchByTitle: () =>
          Promise.resolve({ page: 1, totalPages: 0, totalResults: 0, results: [] }),
        getShowDetails: () =>
          Promise.resolve({
            show: {
              tmdbId: PURGE_TEST_SHOW_TMDB_ID,
              tvdbId: null,
              imdbId: null,
              title: 'Purge-Test Show',
              originalTitle: null,
              overview: null,
              posterPath: null,
              firstAirDate: null,
            },
            seasons: [],
          }),
        getMovieDetails: () => Promise.reject(new Error('not used by this suite')),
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

  async function registerAndLogin(
    email: string,
    displayName: string,
  ): Promise<{ accessToken: string; userId: string }> {
    const registerResponse = await request(httpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: STRONG_PASSWORD, displayName })
      .expect(201);
    const registered = registerResponseSchema.parse(registerResponse.body) as RegisterResponse;

    const loginResponse = await request(httpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: STRONG_PASSWORD })
      .expect(200);
    const body = loginResponse.body as AccessTokenResponse;

    return { accessToken: body.accessToken, userId: registered.id };
  }

  // --------------------------------------------------------------------------
  // No Authorization header at all.
  // --------------------------------------------------------------------------
  describe('without an Authorization header', () => {
    it('rejects with a 401', async () => {
      const response = await request(httpServer())
        .delete('/api/v1/auth/me')
        .send({ password: STRONG_PASSWORD });

      expect(response.status).toBe(401);
    });
  });

  // --------------------------------------------------------------------------
  // Valid token, wrong password confirmation.
  // --------------------------------------------------------------------------
  describe('with a valid access token but the wrong password', () => {
    it('rejects with a 401 problem+json (code INVALID_CREDENTIALS), and the account is NOT deleted', async () => {
      const email = 'delete-wrong-password@bingelog.test';
      const { accessToken } = await registerAndLogin(email, 'Wrong Password Case');

      const response = await request(httpServer())
        .delete('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: 'definitely-not-the-right-password' });

      expect(response.status).toBe(401);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('INVALID_CREDENTIALS');

      // The account must still be fully usable with its real credentials.
      const reloginResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD });
      expect(reloginResponse.status).toBe(200);
    });
  });

  // --------------------------------------------------------------------------
  // Valid token, correct password: the actual erasure.
  // --------------------------------------------------------------------------
  describe('with a valid access token and the correct password', () => {
    it('returns 204 No Content and clears the refresh_token cookie', async () => {
      const email = 'delete-success-204@bingelog.test';
      const { accessToken } = await registerAndLogin(email, 'Success Case');

      const response = await request(httpServer())
        .delete('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: STRONG_PASSWORD });

      expect(response.status).toBe(204);
      expect(response.body).toEqual({});

      const setCookieHeader = response.headers['set-cookie'];
      const cookies: string[] = Array.isArray(setCookieHeader)
        ? setCookieHeader
        : [setCookieHeader ?? ''];
      const refreshCookie = cookies.find((entry) => entry.startsWith('refresh_token='));
      expect(refreshCookie).toBeDefined();
      expect(refreshCookie ?? '').toMatch(/(Max-Age=0|Expires=Thu, 01 Jan 1970)/i);
    });

    it('afterwards, logging in with the old credentials returns 401 (the account is truly gone, not merely relabeled)', async () => {
      const email = 'delete-then-relogin-fails@bingelog.test';
      const { accessToken } = await registerAndLogin(email, 'Relogin Fails Case');

      await request(httpServer())
        .delete('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: STRONG_PASSWORD })
        .expect(204);

      const reloginResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD });

      expect(reloginResponse.status).toBe(401);
    });

    it('afterwards, re-registering with the SAME email succeeds (201): proof of a hard delete, not a soft-hide', async () => {
      const email = 'delete-then-reregister-same-email@bingelog.test';
      const { accessToken } = await registerAndLogin(email, 'Reregister Case');

      await request(httpServer())
        .delete('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: STRONG_PASSWORD })
        .expect(204);

      const reregisterResponse = await request(httpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: STRONG_PASSWORD, displayName: 'Reregistered Person' });

      expect(reregisterResponse.status).toBe(201);
    });
  });

  // --------------------------------------------------------------------------
  // Cascade purge: data owned by the deleted account must not resurface.
  // --------------------------------------------------------------------------
  describe('cascade purge of related data (RGPD right to erasure)', () => {
    it('a favorite created before deletion is gone from the DB afterwards, and a fresh account re-registered with the same email starts with an empty favorites list', async () => {
      const email = 'delete-purges-favorites@bingelog.test';
      const { accessToken, userId } = await registerAndLogin(email, 'Purge Case');

      const favoriteResponse = await request(httpServer())
        .post('/api/v1/favorites')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ tmdbId: PURGE_TEST_SHOW_TMDB_ID, mediaType: 'show' })
        .expect(201);
      const favoriteId = (favoriteResponse.body as { id: string }).id;

      await request(httpServer())
        .delete('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: STRONG_PASSWORD })
        .expect(204);

      // Direct DB assertions: the cascade must have actually deleted the
      // rows (hard delete), not merely hidden them behind a flag.
      await expect(prisma.user.findUnique({ where: { id: userId } })).resolves.toBeNull();
      await expect(prisma.favorite.count({ where: { id: favoriteId } })).resolves.toBe(0);

      // Re-registering the same email and re-listing favorites proves the
      // old data can never resurface under a new account sharing that email,
      // from the HTTP surface's point of view too.
      const { accessToken: newAccessToken } = await registerAndLogin(email, 'Purge Case Reborn');

      const listResponse = await request(httpServer())
        .get('/api/v1/favorites')
        .set('Authorization', `Bearer ${newAccessToken}`);

      expect(listResponse.status).toBe(200);
      const body = listResponse.body as { items: unknown[] };
      expect(body.items).toEqual([]);
    });
  });

  // --------------------------------------------------------------------------
  // Request validation: the body itself, gated by deleteAccountRequestSchema.
  // --------------------------------------------------------------------------
  describe('request validation', () => {
    it('rejects (400) a body missing the password field entirely', async () => {
      const { accessToken } = await registerAndLogin(
        'delete-missing-password@bingelog.test',
        'Validation Case',
      );

      const response = await request(httpServer())
        .delete('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({});

      expect(response.status).toBe(400);
    });

    it('rejects (400) a body carrying an unexpected extra key (.strict())', async () => {
      const { accessToken } = await registerAndLogin(
        'delete-extra-key@bingelog.test',
        'Validation Case',
      );

      const response = await request(httpServer())
        .delete('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: STRONG_PASSWORD, confirm: true });

      expect(response.status).toBe(400);
    });
  });
});

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  accountExportSchema,
  type AccessTokenResponse,
  type FavoriteResponse,
  type ListResponse,
  type ProblemDetails,
  type RatingResponse,
  type TrackedItemResponse,
} from '@arcatv/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * This whole file is RED until:
 *   1. `accountExportSchema`/`AccountExport` exist in packages/shared (see
 *      packages/shared/tests/account-export.contract.spec.ts).
 *   2. `ExportAccountDataUseCase` + its `AccountDataExporterPort` exist (see
 *      apps/api/src/account/application/use-cases/export-account-data.use-case.spec.ts)
 *      and a Prisma-backed implementation of that port is wired into
 *      `AccountModule`, reconstructing each polymorphic identity (tracked
 *      items / ratings / favorites / list items) via its show/movie/season/
 *      episode relations — mirrors `PrismaRatingsRepository`'s existing
 *      `TARGET_INCLUDE` + `toRatingRecord` pattern
 *      (apps/api/src/ratings/infrastructure/prisma-ratings.repository.ts).
 *   3. `AccountController` gains a `GET me/export` handler, PROTECTED (no
 *      `@Public()`, so it falls through to the global JwtAuthGuard exactly
 *      like `me`/`deleteMe`):
 *        @Get('me/export')
 *        async exportMe(@CurrentUser() userId: string): Promise<AccountExport> {
 *          return this.exportAccountDataUseCase.execute(userId);
 *        }
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID = 9601;
const MOVIE_TMDB_ID = 9602;

describe('GET /api/v1/auth/me/export (e2e)', () => {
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
    process.env['JWT_ACCESS_SECRET'] = 'test-access-secret-not-used-in-production';
    process.env['TMDB_API_KEY'] = 'account-export-suite-key';

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // `TmdbHttpClient` is stubbed exactly like the other *-http.e2e-spec.ts
    // suites — this suite is about the export endpoint, not catalog behavior.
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
              title: 'Export Test Show',
              originalTitle: null,
              overview: null,
              posterPath: null,
              firstAirDate: null,
            },
            seasons: [],
          }),
        getMovieDetails: (tmdbId: number) =>
          Promise.resolve({
            tmdbId,
            imdbId: null,
            title: 'Export Test Movie',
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

  function authed(accessToken: string): { Authorization: string } {
    return { Authorization: `Bearer ${accessToken}` };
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
    it('rejects with a 401 problem+json, never leaking any account data', async () => {
      const response = await request(httpServer()).get('/api/v1/auth/me/export');

      expect(response.status).toBe(401);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.status).toBe(401);
      expect(response.body).not.toHaveProperty('account');
      expect(response.body).not.toHaveProperty('favorites');
    });
  });

  describe('with a malformed or invalid Bearer token', () => {
    it('rejects with a 401 when the Authorization header has no Bearer scheme', async () => {
      const response = await request(httpServer())
        .get('/api/v1/auth/me/export')
        .set('Authorization', 'Basic dXNlcjpwYXNz');

      expect(response.status).toBe(401);
    });
  });

  // --------------------------------------------------------------------------
  // A valid token, brand-new account — every collection must be empty.
  // --------------------------------------------------------------------------
  describe('with a valid access token, brand-new account (nothing tracked/rated/favorited/listed yet)', () => {
    it('returns 200, matching accountExportSchema, with correct account fields and every collection empty', async () => {
      const email = 'export-blank-account@arcatv.test';
      const displayName = 'Blank Export User';
      const { accessToken } = await registerAndLogin(email, displayName);

      const response = await request(httpServer())
        .get('/api/v1/auth/me/export')
        .set(authed(accessToken));

      expect(response.status).toBe(200);

      // Throws (failing this test) if the body doesn't match the exact
      // shape — including `.strict()` rejecting any extra/leaked field.
      const parsed = accountExportSchema.parse(response.body);
      expect(parsed.account.email).toBe(email);
      expect(parsed.account.displayName).toBe(displayName);
      expect(typeof parsed.account.id).toBe('string');
      expect(typeof parsed.account.createdAt).toBe('string');
      expect(typeof parsed.exportedAt).toBe('string');

      expect(parsed.trackedItems).toEqual([]);
      expect(parsed.watchedEpisodes).toEqual([]);
      expect(parsed.ratings).toEqual([]);
      expect(parsed.favorites).toEqual([]);
      expect(parsed.lists).toEqual([]);
      expect(parsed.comments).toEqual([]);
      expect(parsed.outgoingFollows).toEqual([]);
      expect(parsed.imports).toEqual([]);
    });
  });

  it('exports the caller’s authored comments without another account’s comments', async () => {
    const email = 'export-comment-owner@arcatv.test';
    const otherEmail = 'export-comment-other@arcatv.test';
    const { accessToken } = await registerAndLogin(email, 'Comment Owner');
    await registerAndLogin(otherEmail, 'Other Comment Owner');
    const owner = await prisma.user.findUniqueOrThrow({ where: { email } });
    const other = await prisma.user.findUniqueOrThrow({ where: { email: otherEmail } });
    await prisma.comment.createMany({ data: [
      { userId: owner.id, mediaType: 'show', tmdbId: SHOW_TMDB_ID, body: 'My comment' },
      { userId: other.id, mediaType: 'show', tmdbId: SHOW_TMDB_ID, body: 'Other comment' },
    ] });

    const response = await request(httpServer()).get('/api/v1/auth/me/export').set(authed(accessToken)).expect(200);
    const parsed = accountExportSchema.parse(response.body);
    expect(parsed.comments).toHaveLength(1);
    expect(parsed.comments?.[0]).toMatchObject({ mediaType: 'show', tmdbId: SHOW_TMDB_ID, body: 'My comment' });
    expect(parsed.comments?.[0]).not.toHaveProperty('userId');
  });

  // --------------------------------------------------------------------------
  // Real data: favorite + tracked item + rating + list/item, then export.
  // --------------------------------------------------------------------------
  describe('with a valid access token, after creating real data across every module', () => {
    let accessToken: string;
    let favoriteId: string;
    let trackedItemId: string;
    let ratingId: string;
    let listId: string;

    beforeAll(async () => {
      const registered = await registerAndLogin('export-populated-account@arcatv.test', 'Populated Export User');
      accessToken = registered.accessToken;

      const favoriteResponse = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed(accessToken))
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' })
        .expect(201);
      favoriteId = (favoriteResponse.body as FavoriteResponse).id;

      const trackingResponse = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed(accessToken))
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' })
        .expect(201);
      trackedItemId = (trackingResponse.body as TrackedItemResponse).id;

      const ratingResponse = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed(accessToken))
        .send({ targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 8 })
        .expect(201);
      ratingId = (ratingResponse.body as RatingResponse).id;

      const listResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed(accessToken))
        .send({ name: 'Export Test List', description: 'For the export e2e suite' })
        .expect(201);
      listId = (listResponse.body as ListResponse).id;

      await request(httpServer())
        .post(`/api/v1/lists/${listId}/items`)
        .set(authed(accessToken))
        .send({ tmdbId: MOVIE_TMDB_ID, mediaType: 'movie' })
        .expect(201);
    });

    it('the export contains the tracked show with the correct mediaType/tmdbId/status', async () => {
      const response = await request(httpServer())
        .get('/api/v1/auth/me/export')
        .set(authed(accessToken))
        .expect(200);

      const body = accountExportSchema.parse(response.body);
      expect(body.trackedItems).toContainEqual(
        expect.objectContaining({ mediaType: 'show', tmdbId: SHOW_TMDB_ID, status: 'PLANNED' }),
      );
      // Sanity: the tracked item id itself never appears on this wire shape.
      expect(JSON.stringify(body.trackedItems)).not.toContain(trackedItemId);
    });

    it('the export contains the favorited show with the correct mediaType/tmdbId', async () => {
      const response = await request(httpServer())
        .get('/api/v1/auth/me/export')
        .set(authed(accessToken))
        .expect(200);

      const body = accountExportSchema.parse(response.body);
      expect(body.favorites).toContainEqual(
        expect.objectContaining({ mediaType: 'show', tmdbId: SHOW_TMDB_ID }),
      );
    });

    it('the export contains the rating with the correct target/tmdbId/score', async () => {
      const response = await request(httpServer())
        .get('/api/v1/auth/me/export')
        .set(authed(accessToken))
        .expect(200);

      const body = accountExportSchema.parse(response.body);
      expect(body.ratings).toContainEqual(
        expect.objectContaining({
          target: { targetType: 'show', tmdbId: SHOW_TMDB_ID },
          score: 8,
        }),
      );
    });

    it('the export contains the list with its name and the movie item positioned correctly', async () => {
      const response = await request(httpServer())
        .get('/api/v1/auth/me/export')
        .set(authed(accessToken))
        .expect(200);

      const body = accountExportSchema.parse(response.body);
      const exportedList = body.lists.find((entry) => entry.name === 'Export Test List');
      expect(exportedList).toBeDefined();
      expect(exportedList?.description).toBe('For the export e2e suite');
      expect(exportedList?.items).toContainEqual(
        expect.objectContaining({ mediaType: 'movie', tmdbId: MOVIE_TMDB_ID, position: 0 }),
      );
      // Sanity: internal resource ids (favorite/rating/list ids) never leak
      // onto this wire shape — only TMDB identities and domain fields do.
      const rawBody = JSON.stringify(response.body);
      expect(rawBody).not.toContain(favoriteId);
      expect(rawBody).not.toContain(ratingId);
      expect(rawBody).not.toContain(listId);
    });
  });

  // --------------------------------------------------------------------------
  // Isolation: user B's export must NEVER contain user A's data.
  // --------------------------------------------------------------------------
  describe('isolation: one user\'s export never contains another user\'s data', () => {
    it("user B's export contains none of user A's favorite/rating/list data", async () => {
      const userA = await registerAndLogin('export-isolation-user-a@arcatv.test', 'Isolation User A');
      const userB = await registerAndLogin('export-isolation-user-b@arcatv.test', 'Isolation User B');

      await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed(userA.accessToken))
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' })
        .expect(201);
      await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed(userA.accessToken))
        .send({ targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9, comment: "A's private thoughts" })
        .expect(201);
      const listResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed(userA.accessToken))
        .send({ name: "A's Private List" })
        .expect(201);
      await request(httpServer())
        .post(`/api/v1/lists/${(listResponse.body as ListResponse).id}/items`)
        .set(authed(userA.accessToken))
        .send({ tmdbId: MOVIE_TMDB_ID, mediaType: 'movie' })
        .expect(201);

      const exportBResponse = await request(httpServer())
        .get('/api/v1/auth/me/export')
        .set(authed(userB.accessToken))
        .expect(200);

      const exportB = accountExportSchema.parse(exportBResponse.body);
      expect(exportB.account.email).toBe('export-isolation-user-b@arcatv.test');
      expect(exportB.favorites).toEqual([]);
      expect(exportB.ratings).toEqual([]);
      expect(exportB.lists).toEqual([]);
      expect(exportB.lists.some((list) => list.name === "A's Private List")).toBe(false);
      expect(JSON.stringify(exportBResponse.body)).not.toContain("A's private thoughts");
    });
  });

  // --------------------------------------------------------------------------
  // No sensitive/internal field ever leaks onto this wire shape.
  // --------------------------------------------------------------------------
  describe('sensitive-field leakage guard', () => {
    it('the response body never carries passwordHash, refresh-token material, or any other internal field', async () => {
      const { accessToken } = await registerAndLogin(
        'export-no-sensitive-fields@arcatv.test',
        'No Sensitive Fields User',
      );

      const response = await request(httpServer())
        .get('/api/v1/auth/me/export')
        .set(authed(accessToken))
        .expect(200);

      const rawBody = JSON.stringify(response.body);
      expect(rawBody).not.toContain('passwordHash');
      expect(rawBody).not.toContain(STRONG_PASSWORD);
      expect(rawBody.toLowerCase()).not.toContain('refreshtoken');
      expect(rawBody.toLowerCase()).not.toContain('tokenhash');
      expect(response.body).not.toHaveProperty('failedLoginCount');
      expect(response.body).not.toHaveProperty('lockedUntil');
      expect((response.body as { account: Record<string, unknown> }).account).not.toHaveProperty('passwordHash');
    });
  });
});

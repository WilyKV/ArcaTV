import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AccessTokenResponse, LibraryResponse, NextEpisodeResponse, ProblemDetails } from '@bingelog/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — PRIORITY MAX (OWASP A01: Broken Access
 * Control / IDOR-BOLA)
 * ============================================================================
 * This is the single most important test file in the `tracking` module's RED
 * suite. It locks in the "strict isolation" decision: EVERY tracking route
 * scopes its query by the authenticated `@CurrentUser()` userId, and
 * accessing (read, write, or delete) another user's `TrackedItem` /
 * `EpisodeWatch` ALWAYS answers 404 — never 403. A 403 would itself leak that
 * the resource exists (just not owned by the caller); 404 makes "doesn't
 * exist" and "exists but isn't yours" indistinguishable to an attacker
 * enumerating ids, which is exactly the anti-enumeration guarantee this suite
 * exists to prove end-to-end (unit-level ownership checks are already
 * covered per use-case — update-tracked-item-status.use-case.spec.ts,
 * delete-tracked-item.use-case.spec.ts, get-next-episode.use-case.spec.ts,
 * mark-season-watched.use-case.spec.ts, mark-up-to-episode.use-case.spec.ts,
 * get-progress.use-case.spec.ts — but only a real HTTP+Postgres run proves
 * the wiring end to end).
 *
 * Required to go GREEN:
 *   - `TrackingModule` mounted in `AppModule`, `TrackingController` WITHOUT
 *     `@Public()` (protected by the global `JwtAuthGuard` by default).
 *   - Every route below scopes its Prisma query by userId — the isolation
 *     must happen at the repository/use-case layer, not by comparing ids in
 *     the controller after already reading the row (a subtle bug: reading
 *     row-then-403 still leaks existence via response TIMING/shape
 *     differences in some implementations — reading scoped by userId in the
 *     first place sidesteps that entirely).
 *   - `TrackingErrorFilter` maps `TrackedItemNotFoundError`/
 *     `EpisodeNotFoundError` to 404 (see tracking-error.filter.spec.ts).
 *
 * ROUTE × ISOLATION MATRIX asserted below (userId always from the JWT, never
 * the body/query/path):
 *
 *   Route                                                                | no token | B on A's id
 *   ----------------------------------------------------------------------|----------|------------
 *   GET    /api/v1/tracking/library                                       |   401    |  200 (never contains A's items)
 *   GET    /api/v1/tracking/items/:trackedItemId/progress                 |   401    |    404
 *   PATCH  /api/v1/tracking/items/:trackedItemId/status                   |   401    |    404
 *   DELETE /api/v1/tracking/items/:trackedItemId                          |   401    |    404
 *   GET    /api/v1/tracking/items/:trackedItemId/next-episode             |   401    |    404
 *   POST   /api/v1/tracking/items/:trackedItemId/seasons/1/watched        |   401    |    404
 *   POST   /api/v1/tracking/items/:trackedItemId/episodes/:epId/watched-up-to | 401  |    404
 *   GET    /api/v1/tracking/items/:trackedItemId/watched-episodes         |   401    |    404
 *   GET    /api/v1/tracking/items/:trackedItemId/episodes                 |   401    |    404 — tranche 2bis ("fiche série épisodes enrichie")
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID = 5001;

describe('tracking isolation (e2e) — strict per-user scoping, 404 not 403', () => {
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
    process.env['TMDB_API_KEY'] = 'tracking-isolation-suite-key';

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
                season: {
                  tmdbId: null,
                  seasonNumber: 1,
                  title: 'Season 1',
                  overview: null,
                  posterPath: null,
                  airDate: null,
                },
                episodes: [
                  { tmdbId: null, episodeNumber: 1, title: 'Pilot', overview: null, airDate: null, runtimeMinutes: null },
                  { tmdbId: null, episodeNumber: 2, title: 'Episode 2', overview: null, airDate: null, runtimeMinutes: null },
                ],
              },
            ],
          }),
        getMovieDetails: () =>
          Promise.resolve({
            tmdbId: 6001,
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

  describe('fully set up scenario: A creates + watches, B tries everything against A\'s ids', () => {
    let tokenA: string;
    let tokenB: string;
    let trackedItemIdA: string;
    let episodeIdA: string;

    beforeAll(async () => {
      const userA = await registerAndLogin('isolation-user-a@bingelog.test');
      const userB = await registerAndLogin('isolation-user-b@bingelog.test');
      tokenA = userA.accessToken;
      tokenB = userB.accessToken;

      const createResponse = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed(tokenA))
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' })
        .expect(201);
      trackedItemIdA = (createResponse.body as { id: string }).id;

      const nextEpisodeResponse = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemIdA}/next-episode`)
        .set(authed(tokenA))
        .expect(200);
      const nextEpisode = (nextEpisodeResponse.body as NextEpisodeResponse).episode;
      if (nextEpisode === null) {
        throw new Error('test fixture setup failed: expected a next episode to exist');
      }
      episodeIdA = nextEpisode.episodeId;

      await request(httpServer())
        .post(`/api/v1/tracking/episodes/${episodeIdA}/watched`)
        .set(authed(tokenA))
        .expect(200);
    });

    it("returns 404 (not 403) when B reads A's tracked item progress", async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemIdA}/progress`)
        .set(authed(tokenB));

      expect(response.status).toBe(404);
      expect(response.status).not.toBe(403);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TRACKED_ITEM_NOT_FOUND');
    });

    it("returns 404 (not 403) when B tries to PATCH A's tracked item status", async () => {
      const response = await request(httpServer())
        .patch(`/api/v1/tracking/items/${trackedItemIdA}/status`)
        .set(authed(tokenB))
        .send({ status: 'DROPPED' });

      expect(response.status).toBe(404);
    });

    it("does NOT change A's status when B's PATCH attempt is rejected", async () => {
      await request(httpServer())
        .patch(`/api/v1/tracking/items/${trackedItemIdA}/status`)
        .set(authed(tokenB))
        .send({ status: 'DROPPED' });

      const progress = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemIdA}/progress`)
        .set(authed(tokenA))
        .expect(200);

      // Never DROPPED — B's attempted write must not have taken effect.
      expect(JSON.stringify(progress.body)).not.toContain('"DROPPED"');
    });

    it("returns 404 (not 403) when B tries to DELETE A's tracked item", async () => {
      const response = await request(httpServer())
        .delete(`/api/v1/tracking/items/${trackedItemIdA}`)
        .set(authed(tokenB));

      expect(response.status).toBe(404);
    });

    it("does NOT delete A's tracked item when B's DELETE attempt is rejected (A can still read it afterwards)", async () => {
      await request(httpServer())
        .delete(`/api/v1/tracking/items/${trackedItemIdA}`)
        .set(authed(tokenB));

      await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemIdA}/progress`)
        .set(authed(tokenA))
        .expect(200);
    });

    it("returns 404 (not 403) when B reads A's next-episode", async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemIdA}/next-episode`)
        .set(authed(tokenB));

      expect(response.status).toBe(404);
    });

    it("returns 404 (not 403) when B reads A's watched-episodes", async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemIdA}/watched-episodes`)
        .set(authed(tokenB));

      expect(response.status).toBe(404);
      expect(response.status).not.toBe(403);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TRACKED_ITEM_NOT_FOUND');
    });

    it("returns 404 (not 403) when B reads A's episodes view (tranche 2bis)", async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemIdA}/episodes`)
        .set(authed(tokenB));

      expect(response.status).toBe(404);
      expect(response.status).not.toBe(403);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TRACKED_ITEM_NOT_FOUND');
    });

    it("returns 404 (not 403) when B tries to bulk-mark A's season watched", async () => {
      const response = await request(httpServer())
        .post(`/api/v1/tracking/items/${trackedItemIdA}/seasons/1/watched`)
        .set(authed(tokenB));

      expect(response.status).toBe(404);
    });

    it("returns 404 (not 403) when B tries to mark-up-to an episode on A's tracked item", async () => {
      const response = await request(httpServer())
        .post(`/api/v1/tracking/items/${trackedItemIdA}/episodes/${episodeIdA}/watched-up-to`)
        .set(authed(tokenB));

      expect(response.status).toBe(404);
    });

    it("B unmarking the SAME episode (shared catalog data) affects only B's own watch state, never A's", async () => {
      await request(httpServer())
        .delete(`/api/v1/tracking/episodes/${episodeIdA}/watched`)
        .set(authed(tokenB))
        .expect(204);

      const progress = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemIdA}/progress`)
        .set(authed(tokenA))
        .expect(200);

      // A's watched count is unaffected by B's unrelated unmark call.
      expect(progress.body).toMatchObject({ mediaType: 'show', watchedEpisodes: 1 });
    });

    it("B's own library never contains A's tracked item", async () => {
      const response = await request(httpServer())
        .get('/api/v1/tracking/library')
        .set(authed(tokenB))
        .expect(200);

      const body = response.body as LibraryResponse;
      expect(body.items.some((item) => item.trackedItemId === trackedItemIdA)).toBe(false);
    });

    it("A's own library DOES contain A's tracked item (sanity check the isolation isn't just hiding everything)", async () => {
      const response = await request(httpServer())
        .get('/api/v1/tracking/library')
        .set(authed(tokenA))
        .expect(200);

      const body = response.body as LibraryResponse;
      expect(body.items.some((item) => item.trackedItemId === trackedItemIdA)).toBe(true);
    });
  });

  describe('no Authorization header at all: every tracking route answers 401, never leaking whether the id exists', () => {
    const arbitraryId = '00000000-0000-7000-8000-000000000000';

    type UnauthenticatedRouteCase = ['get' | 'post' | 'patch' | 'delete', string];

    const unauthenticatedRouteCases: UnauthenticatedRouteCase[] = [
      ['get', '/api/v1/tracking/library'],
      ['get', `/api/v1/tracking/items/${arbitraryId}/progress`],
      ['patch', `/api/v1/tracking/items/${arbitraryId}/status`],
      ['delete', `/api/v1/tracking/items/${arbitraryId}`],
      ['get', `/api/v1/tracking/items/${arbitraryId}/next-episode`],
      ['get', `/api/v1/tracking/items/${arbitraryId}/watched-episodes`],
      ['get', `/api/v1/tracking/items/${arbitraryId}/episodes`],
      ['post', `/api/v1/tracking/items/${arbitraryId}/seasons/1/watched`],
      ['post', `/api/v1/tracking/episodes/${arbitraryId}/watched`],
      ['delete', `/api/v1/tracking/episodes/${arbitraryId}/watched`],
    ];

    it.each(unauthenticatedRouteCases)('%s %s returns 401 with no token', async (method, url) => {
      const response = await request(httpServer())[method](url);

      expect(response.status).toBe(401);
      expect(response.headers['content-type']).toContain('application/problem+json');
    });
  });
});

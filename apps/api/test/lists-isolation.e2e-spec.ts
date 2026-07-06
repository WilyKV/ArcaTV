import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type {
  AccessTokenResponse,
  ListDetailResponse,
  ListListsResponse,
  ListResponse,
  ProblemDetails,
} from '@bingelog/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — PRIORITY MAX (OWASP A01: Broken Access
 * Control / IDOR-BOLA, ADR-0009 — including the CROSSED ownership case)
 * ============================================================================
 * This is the single most important test file in the `lists` module's RED
 * suite. It locks in the "strict isolation" decision end-to-end:
 *
 *   1. Standard BOLA: every lists route scopes its query by the
 *      authenticated `@CurrentUser()` userId — B can never read/write/delete
 *      A's list, always 404, never 403.
 *   2. THE CROSSED CASE (unique to `lists`, called out explicitly in this
 *      module's design decisions): even when a list DOES belong to the
 *      caller, an `:itemId` that belongs to a DIFFERENT list — including
 *      another list OWNED BY THE SAME CALLER — must still 404. Concretely:
 *      caller X owns both list A and list B; calling
 *      `DELETE /lists/A/items/:itemIdOfB` must answer 404
 *      (`LIST_ITEM_NOT_FOUND`), never delete B's item.
 *
 * Required to go GREEN:
 *   - `ListsModule` mounted in `AppModule`, `ListsController` WITHOUT
 *     `@Public()`.
 *   - Every route scopes its Prisma query by userId AND (for item routes)
 *     by listId — ownership of the list is checked BEFORE ownership of the
 *     item within it.
 *   - `ListsErrorFilter` maps `ListNotFoundError`/`ListItemNotFoundError` to
 *     404.
 *
 * ROUTE × ISOLATION MATRIX asserted below (userId always from the JWT, never
 * the body/query/path):
 *
 *   Route                                          | no token | B on A's id | crossed (A's list, B's... N/A see below)
 *   ------------------------------------------------|----------|-------------|-------------------------------------------
 *   GET    /api/v1/lists                            |   401    | 200 (never contains A's lists)
 *   GET    /api/v1/lists/:listId                    |   401    |    404
 *   PATCH  /api/v1/lists/:listId                    |   401    |    404
 *   DELETE /api/v1/lists/:listId                    |   401    |    404
 *   POST   /api/v1/lists/:listId/items              |   401    |    404
 *   DELETE /api/v1/lists/:listId/items/:itemId      |   401    |    404      | 404 (crossed — same caller, different list)
 *   POST   /api/v1/lists/:listId/reorder            |   401    |    404
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID_A = 4501;
const SHOW_TMDB_ID_B = 4502;

describe('lists isolation (e2e) — strict per-user scoping, 404 not 403, including the crossed case', () => {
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
    process.env['TMDB_API_KEY'] = 'lists-isolation-suite-key';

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
              title: `Isolation Test Show ${tmdbId}`,
              originalTitle: null,
              overview: null,
              posterPath: null,
              firstAirDate: null,
            },
            seasons: [],
          }),
        getMovieDetails: () =>
          Promise.resolve({
            tmdbId: 6601,
            imdbId: null,
            title: 'Isolation Test List Movie',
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

  describe("standard BOLA: A creates a list + item, B tries everything against A's ids", () => {
    let tokenA: string;
    let tokenB: string;
    let listIdA: string;
    let itemIdA: string;

    beforeAll(async () => {
      const userA = await registerAndLogin('lists-isolation-user-a@bingelog.test');
      const userB = await registerAndLogin('lists-isolation-user-b@bingelog.test');
      tokenA = userA.accessToken;
      tokenB = userB.accessToken;

      const createListResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed(tokenA))
        .send({ name: "A's Private List" })
        .expect(201);
      listIdA = (createListResponse.body as ListResponse).id;

      const addItemResponse = await request(httpServer())
        .post(`/api/v1/lists/${listIdA}/items`)
        .set(authed(tokenA))
        .send({ tmdbId: SHOW_TMDB_ID_A, mediaType: 'show' })
        .expect(201);
      itemIdA = (addItemResponse.body as { id: string }).id;
    });

    it("returns 404 (not 403) when B reads A's list detail", async () => {
      const response = await request(httpServer()).get(`/api/v1/lists/${listIdA}`).set(authed(tokenB));

      expect(response.status).toBe(404);
      expect(response.status).not.toBe(403);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('LIST_NOT_FOUND');
    });

    it("returns 404 (not 403) when B tries to PATCH (rename) A's list", async () => {
      const response = await request(httpServer())
        .patch(`/api/v1/lists/${listIdA}`)
        .set(authed(tokenB))
        .send({ name: 'Hijacked Name' });

      expect(response.status).toBe(404);
    });

    it("does NOT rename A's list when B's PATCH attempt is rejected", async () => {
      await request(httpServer())
        .patch(`/api/v1/lists/${listIdA}`)
        .set(authed(tokenB))
        .send({ name: 'Hijacked Name' });

      const detail = await request(httpServer()).get(`/api/v1/lists/${listIdA}`).set(authed(tokenA)).expect(200);

      expect((detail.body as ListDetailResponse).name).not.toBe('Hijacked Name');
    });

    it("returns 404 (not 403) when B tries to add an item to A's list", async () => {
      const response = await request(httpServer())
        .post(`/api/v1/lists/${listIdA}/items`)
        .set(authed(tokenB))
        .send({ tmdbId: SHOW_TMDB_ID_B, mediaType: 'show' });

      expect(response.status).toBe(404);
    });

    it("returns 404 (not 403) when B tries to DELETE an item from A's list", async () => {
      const response = await request(httpServer())
        .delete(`/api/v1/lists/${listIdA}/items/${itemIdA}`)
        .set(authed(tokenB));

      expect(response.status).toBe(404);
    });

    it("does NOT delete A's item when B's DELETE attempt is rejected", async () => {
      await request(httpServer()).delete(`/api/v1/lists/${listIdA}/items/${itemIdA}`).set(authed(tokenB));

      const detail = await request(httpServer()).get(`/api/v1/lists/${listIdA}`).set(authed(tokenA)).expect(200);

      expect((detail.body as ListDetailResponse).items.some((item) => item.id === itemIdA)).toBe(true);
    });

    it("returns 404 (not 403) when B tries to reorder A's list", async () => {
      const response = await request(httpServer())
        .post(`/api/v1/lists/${listIdA}/reorder`)
        .set(authed(tokenB))
        .send({ orderedItemIds: [itemIdA] });

      expect(response.status).toBe(404);
    });

    it("returns 404 (not 403) when B tries to DELETE A's whole list", async () => {
      const response = await request(httpServer()).delete(`/api/v1/lists/${listIdA}`).set(authed(tokenB));

      expect(response.status).toBe(404);
    });

    it("does NOT delete A's list when B's DELETE attempt is rejected (A can still read it afterwards)", async () => {
      await request(httpServer()).delete(`/api/v1/lists/${listIdA}`).set(authed(tokenB));

      await request(httpServer()).get(`/api/v1/lists/${listIdA}`).set(authed(tokenA)).expect(200);
    });

    it("B's own lists never contain A's list", async () => {
      const response = await request(httpServer()).get('/api/v1/lists').set(authed(tokenB)).expect(200);

      const body = response.body as ListListsResponse;
      expect(body.items.some((item) => item.id === listIdA)).toBe(false);
    });
  });

  describe('THE CROSSED CASE: same caller owns two lists, an itemId from one is used against the other', () => {
    let tokenX: string;
    let listXAId: string;
    let listXBId: string;
    let itemOfListB: string;

    beforeAll(async () => {
      const userX = await registerAndLogin('lists-isolation-crossed-user@bingelog.test');
      tokenX = userX.accessToken;

      const createListAResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed(tokenX))
        .send({ name: 'Crossed List A' })
        .expect(201);
      listXAId = (createListAResponse.body as ListResponse).id;

      const createListBResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed(tokenX))
        .send({ name: 'Crossed List B' })
        .expect(201);
      listXBId = (createListBResponse.body as ListResponse).id;

      const addItemToBResponse = await request(httpServer())
        .post(`/api/v1/lists/${listXBId}/items`)
        .set(authed(tokenX))
        .send({ tmdbId: SHOW_TMDB_ID_B, mediaType: 'show' })
        .expect(201);
      itemOfListB = (addItemToBResponse.body as { id: string }).id;
    });

    it("returns 404 (LIST_ITEM_NOT_FOUND) when X tries to DELETE list B's item via list A's URL", async () => {
      const response = await request(httpServer())
        .delete(`/api/v1/lists/${listXAId}/items/${itemOfListB}`)
        .set(authed(tokenX));

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('LIST_ITEM_NOT_FOUND');
    });

    it("does NOT delete list B's item when the crossed DELETE attempt is rejected", async () => {
      await request(httpServer()).delete(`/api/v1/lists/${listXAId}/items/${itemOfListB}`).set(authed(tokenX));

      const detailB = await request(httpServer()).get(`/api/v1/lists/${listXBId}`).set(authed(tokenX)).expect(200);

      expect((detailB.body as ListDetailResponse).items.some((item) => item.id === itemOfListB)).toBe(true);
    });

    it("returns 404 (LIST_ITEM_NOT_FOUND) when X tries to reorder list A using list B's item id", async () => {
      const response = await request(httpServer())
        .post(`/api/v1/lists/${listXAId}/reorder`)
        .set(authed(tokenX))
        .send({ orderedItemIds: [itemOfListB] });

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('LIST_ITEM_NOT_FOUND');
    });
  });

  describe('no Authorization header at all: every lists route answers 401, never leaking whether the id exists', () => {
    const arbitraryId = '00000000-0000-7000-8000-000000000000';

    type UnauthenticatedRouteCase = ['get' | 'post' | 'patch' | 'delete', string];

    const unauthenticatedRouteCases: UnauthenticatedRouteCase[] = [
      ['get', '/api/v1/lists'],
      ['post', '/api/v1/lists'],
      ['get', `/api/v1/lists/${arbitraryId}`],
      ['patch', `/api/v1/lists/${arbitraryId}`],
      ['delete', `/api/v1/lists/${arbitraryId}`],
      ['post', `/api/v1/lists/${arbitraryId}/items`],
      ['delete', `/api/v1/lists/${arbitraryId}/items/${arbitraryId}`],
      ['post', `/api/v1/lists/${arbitraryId}/reorder`],
    ];

    it.each(unauthenticatedRouteCases)('%s %s returns 401 with no token', async (method, url) => {
      const response = await request(httpServer())[method](url);

      expect(response.status).toBe(401);
      expect(response.headers['content-type']).toContain('application/problem+json');
    });
  });
});

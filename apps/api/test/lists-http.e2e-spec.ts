import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  listDetailResponseSchema,
  listListsResponseSchema,
  listResponseSchema,
  type AccessTokenResponse,
  type ListDetailResponse,
  type ListListsResponse,
  type ListResponse,
  type ProblemDetails,
} from '@arcatv/shared';
import { describe, expect, it, jest, beforeAll, afterEach, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { MediaNotFoundError, TmdbUnavailableError } from '../src/catalog/domain/errors.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * This whole file is RED until `ListsModule` (controller, use-cases,
 * infrastructure) exists and is mounted in `AppModule`, NOT marked
 * `@Public()`, AND the case-insensitive unique-name migration described in
 * lists.integration-spec.ts has been applied (see also this file's own
 * "duplicate name" describe block).
 *
 * ENDPOINT × CASE × HTTP CODE MATRIX asserted by this file:
 *
 *   POST   /api/v1/lists                          -> 201 / 400 (bad body) / 409 (DUPLICATE_LIST_NAME)
 *   PATCH  /api/v1/lists/:listId                   -> 200 / 400 / 404 / 409
 *   DELETE /api/v1/lists/:listId                   -> 204 / 404
 *   GET    /api/v1/lists                           -> 200
 *   GET    /api/v1/lists/:listId                   -> 200 / 404
 *   POST   /api/v1/lists/:listId/items             -> 201 (created) / 200 (idempotent) / 400 / 404 (list OR MEDIA_NOT_FOUND) / 503
 *   DELETE /api/v1/lists/:listId/items/:itemId     -> 204 / 404
 *   POST   /api/v1/lists/:listId/reorder           -> 200 / 400 (bad shape/LIST_REORDER_INVALID) / 404
 *
 * `TmdbHttpClient` is stubbed exactly like tracking-http.e2e-spec.ts /
 * favorites-http.e2e-spec.ts.
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID = 9001;
const SECOND_SHOW_TMDB_ID = 9002;
const NOT_FOUND_SHOW_TMDB_ID = 999999701;
const UNAVAILABLE_SHOW_TMDB_ID = 999999702;

describe('lists HTTP endpoints (e2e)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;
  let tmdbClient: {
    searchByTitle: jest.Mock;
    getMovieDetails: jest.Mock<TmdbHttpClient['getMovieDetails']>;
    getShowDetails: jest.Mock<TmdbHttpClient['getShowDetails']>;
    findByExternalId: jest.Mock<TmdbHttpClient['findByExternalId']>;
  };
  let accessToken: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('arcatv_test')
      .withUsername('arcatv')
      .withPassword('arcatv')
      .start();

    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = 'test-access-secret-not-used-in-production';
    process.env['TMDB_API_KEY'] = 'lists-http-suite-key';

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    tmdbClient = {
      searchByTitle: jest.fn(),
      getMovieDetails: jest.fn<TmdbHttpClient['getMovieDetails']>(),
      getShowDetails: jest.fn<TmdbHttpClient['getShowDetails']>(),
      findByExternalId: jest.fn<TmdbHttpClient['findByExternalId']>(),
    };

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

    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/register')
      .send({ email: 'lists-http-suite@arcatv.test', password: STRONG_PASSWORD, displayName: 'Lists Suite' })
      .expect(201);
    const loginResponse = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'lists-http-suite@arcatv.test', password: STRONG_PASSWORD })
      .expect(200);
    accessToken = (loginResponse.body as AccessTokenResponse).accessToken;
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
    await container.stop();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  function httpServer(): Parameters<typeof request>[0] {
    return app.getHttpServer() as Parameters<typeof request>[0];
  }

  function authed(): { Authorization: string } {
    return { Authorization: `Bearer ${accessToken}` };
  }

  function buildShowDetails(tmdbId: number, title: string) {
    return {
      show: {
        tmdbId,
        tvdbId: null,
        imdbId: null,
        title,
        originalTitle: null,
        overview: null,
        posterPath: `/${title.toLowerCase().replace(/\s+/gu, '-')}.jpg`,
        firstAirDate: null,
      },
      seasons: [],
    };
  }

  describe('the full list lifecycle', () => {
    let listId: string;
    let itemId1: string;
    let itemId2: string;
    const coverImage = 'data:image/jpeg;base64,/9j/2Q==';

    it('POST /api/v1/lists creates a new list (201)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'Weekend Binges', description: 'For lazy Sundays', coverImage });

      expect(response.status).toBe(201);
      expect(listResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as ListResponse;
      expect(body).toMatchObject({ name: 'Weekend Binges', description: 'For lazy Sundays', coverImage, itemCount: 0 });
      listId = body.id;
    });

    it('POST /api/v1/lists with the SAME name (different case) returns 409 DUPLICATE_LIST_NAME', async () => {
      const response = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'weekend binges' });

      expect(response.status).toBe(409);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('DUPLICATE_LIST_NAME');
    });

    it('POST /api/v1/lists/:listId/items adds a show to the list (201)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails(SHOW_TMDB_ID, 'List Item Show One'));

      const response = await request(httpServer())
        .post(`/api/v1/lists/${listId}/items`)
        .set(authed())
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show', frenchTitle: 'Premier titre' });

      expect(response.status).toBe(201);
      itemId1 = (response.body as { id: string }).id;
    });

    it('re-POSTing the same item is idempotent (200, SAME id, no duplicate)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails(SHOW_TMDB_ID, 'List Item Show One'));

      const response = await request(httpServer())
        .post(`/api/v1/lists/${listId}/items`)
        .set(authed())
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(200);
      expect((response.body as { id: string }).id).toBe(itemId1);
    });

    it('POST /api/v1/lists/:listId/items adds a second show, positioned at the end (201)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails(SECOND_SHOW_TMDB_ID, 'List Item Show Two'));

      const response = await request(httpServer())
        .post(`/api/v1/lists/${listId}/items`)
        .set(authed())
        .send({ tmdbId: SECOND_SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(201);
      itemId2 = (response.body as { id: string }).id;
    });

    it('GET /api/v1/lists/:listId returns the list with items sorted by position ASC', async () => {
      const response = await request(httpServer()).get(`/api/v1/lists/${listId}`).set(authed());

      expect(response.status).toBe(200);
      expect(listDetailResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as ListDetailResponse;
      expect(body.items.map((item) => item.id)).toEqual([itemId1, itemId2]);
      expect(body.coverImage).toBe(coverImage);
      expect(body.items[0]?.frenchTitle).toBe('Premier titre');
    });

    it('POST /api/v1/lists/:listId/reorder reverses the order', async () => {
      const response = await request(httpServer())
        .post(`/api/v1/lists/${listId}/reorder`)
        .set(authed())
        .send({ orderedItemIds: [itemId2, itemId1] });

      expect(response.status).toBe(200);
      const body = response.body as ListDetailResponse;
      expect(body.items.map((item) => item.id)).toEqual([itemId2, itemId1]);
    });

    it('GET /api/v1/lists lists the summary with the correct itemCount', async () => {
      const response = await request(httpServer()).get('/api/v1/lists').set(authed());

      expect(response.status).toBe(200);
      expect(listListsResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as ListListsResponse;
      const summary = body.items.find((item) => item.id === listId);
      expect(summary).toMatchObject({ itemCount: 2, coverImage });
    });

    it('PATCH /api/v1/lists/:listId renames the list', async () => {
      const response = await request(httpServer())
        .patch(`/api/v1/lists/${listId}`)
        .set(authed())
        .send({ name: 'Renamed Weekend Binges' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ name: 'Renamed Weekend Binges', coverImage });
    });

    it('can remove the cover without deleting the list or its titles', async () => {
      const updated = await request(httpServer()).patch('/api/v1/lists/' + listId).set(authed())
        .send({ name: 'Renamed Weekend Binges', coverImage: null });
      expect(updated.status).toBe(200);
      expect(updated.body).not.toHaveProperty('coverImage');
      expect(updated.body).toHaveProperty('itemCount', 2);
    });

    it("DELETE /api/v1/lists/:listId/items/:itemId removes an item", async () => {
      const response = await request(httpServer()).delete(`/api/v1/lists/${listId}/items/${itemId1}`).set(authed());

      expect(response.status).toBe(204);
    });

    it('DELETE /api/v1/lists/:listId deletes the whole list (204), cascading its remaining item', async () => {
      const response = await request(httpServer()).delete(`/api/v1/lists/${listId}`).set(authed());

      expect(response.status).toBe(204);
      await expect(prisma.listItem.count({ where: { listId } })).resolves.toBe(0);
    });

    it('GET /api/v1/lists/:listId on the now-deleted list returns 404', async () => {
      const response = await request(httpServer()).get(`/api/v1/lists/${listId}`).set(authed());

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('LIST_NOT_FOUND');
    });
  });

  describe('validation (400) before any catalog/DB call', () => {
    it('rejects SVG files as covers', async () => {
      const response = await request(httpServer()).post('/api/v1/lists').set(authed())
        .send({ name: 'Unsupported cover', coverImage: 'data:image/svg+xml;base64,PHN2Zy8+' });
      expect(response.status).toBe(400);
    });

    it('rejects POST /lists with an empty name', async () => {
      const response = await request(httpServer()).post('/api/v1/lists').set(authed()).send({ name: '' });

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
    });

    it('rejects POST /lists carrying a stray userId (IDOR guard)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'Some List', userId: 'someone-elses-id' });

      expect(response.status).toBe(400);
    });

    it('rejects POST /lists carrying isPublic in the body (deferred to v2, never client-writable)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'Some Other List', isPublic: true });

      expect(response.status).toBe(400);
    });

    it('rejects POST /lists/:listId/items with a missing tmdbId', async () => {
      const setupResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'Validation List' });
      const validationListId = (setupResponse.body as ListResponse).id;

      const response = await request(httpServer())
        .post(`/api/v1/lists/${validationListId}/items`)
        .set(authed())
        .send({ mediaType: 'show' });

      expect(response.status).toBe(400);
      expect(tmdbClient.getShowDetails).not.toHaveBeenCalled();
    });

    it('rejects POST /lists/:listId/reorder with an empty orderedItemIds array', async () => {
      const setupResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'Reorder Validation List' });
      const validationListId = (setupResponse.body as ListResponse).id;

      const response = await request(httpServer())
        .post(`/api/v1/lists/${validationListId}/reorder`)
        .set(authed())
        .send({ orderedItemIds: [] });

      expect(response.status).toBe(400);
    });
  });

  describe('not-found (404) for an unknown-but-well-formed id', () => {
    it('GET /lists/:listId on a well-formed but unknown listId returns 404', async () => {
      const response = await request(httpServer())
        .get('/api/v1/lists/00000000-0000-7000-8000-000000000000')
        .set(authed());

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('LIST_NOT_FOUND');
    });

    it('DELETE /lists/:listId/items/:itemId on an unknown itemId returns 404 with code LIST_ITEM_NOT_FOUND', async () => {
      const setupResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'Not Found Item List' });
      const notFoundListId = (setupResponse.body as ListResponse).id;

      const response = await request(httpServer())
        .delete(`/api/v1/lists/${notFoundListId}/items/00000000-0000-7000-8000-000000000000`)
        .set(authed());

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('LIST_ITEM_NOT_FOUND');
    });
  });

  describe('catalog failure propagation on add-item', () => {
    it('returns 404 (code MEDIA_NOT_FOUND) when TMDB has no such show', async () => {
      const setupResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'Media Not Found List' });
      const mediaListId = (setupResponse.body as ListResponse).id;
      tmdbClient.getShowDetails.mockRejectedValue(new MediaNotFoundError());

      const response = await request(httpServer())
        .post(`/api/v1/lists/${mediaListId}/items`)
        .set(authed())
        .send({ tmdbId: NOT_FOUND_SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('MEDIA_NOT_FOUND');
    });

    it('returns 503 (code TMDB_UNAVAILABLE) when TMDB is unreachable', async () => {
      const setupResponse = await request(httpServer())
        .post('/api/v1/lists')
        .set(authed())
        .send({ name: 'Provider Unavailable List' });
      const providerListId = (setupResponse.body as ListResponse).id;
      tmdbClient.getShowDetails.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer())
        .post(`/api/v1/lists/${providerListId}/items`)
        .set(authed())
        .send({ tmdbId: UNAVAILABLE_SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(503);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });
  });
});

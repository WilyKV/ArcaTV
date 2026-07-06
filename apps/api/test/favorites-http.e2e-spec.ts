import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  listFavoritesResponseSchema,
  favoriteResponseSchema,
  type AccessTokenResponse,
  type FavoriteResponse,
  type ListFavoritesResponse,
  type ProblemDetails,
} from '@bingelog/shared';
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
 * This whole file is RED until `FavoritesModule` (controller, use-cases,
 * infrastructure) exists and is mounted in `AppModule`, NOT marked
 * `@Public()` (see favorites-isolation.e2e-spec.ts for the isolation-specific
 * suite; this file is the nominal happy-path + validation/error-mapping
 * journey through EVERY favorites endpoint).
 *
 * ENDPOINT × CASE × HTTP CODE MATRIX asserted by this file:
 *
 *   POST   /api/v1/favorites          -> 201 (created) / 200 (idempotent, already favorited) / 400 (bad body) / 404 (MEDIA_NOT_FOUND) / 503 (TMDB_UNAVAILABLE)
 *   GET    /api/v1/favorites          -> 200 (items, enriched, createdAt DESC)
 *   DELETE /api/v1/favorites/:id      -> 204 / 404
 *
 * `TmdbHttpClient` is stubbed exactly like tracking-http.e2e-spec.ts — the
 * only external dependency, everything else (Postgres via testcontainers, the
 * real Nest DI graph, real register/login) is real.
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID = 8001;
const MOVIE_TMDB_ID = 8002;
const NOT_FOUND_SHOW_TMDB_ID = 999999801;
const UNAVAILABLE_SHOW_TMDB_ID = 999999802;

describe('favorites HTTP endpoints (e2e)', () => {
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
      .withDatabase('bingelog_test')
      .withUsername('bingelog')
      .withPassword('bingelog')
      .start();

    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = 'test-access-secret-not-used-in-production';
    process.env['TMDB_API_KEY'] = 'favorites-http-suite-key';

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
      .send({ email: 'favorites-http-suite@bingelog.test', password: STRONG_PASSWORD, displayName: 'Favorites Suite' })
      .expect(201);
    const loginResponse = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'favorites-http-suite@bingelog.test', password: STRONG_PASSWORD })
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

  function buildShowDetails() {
    return {
      show: {
        tmdbId: SHOW_TMDB_ID,
        tvdbId: null,
        imdbId: null,
        title: 'Favorited Show',
        originalTitle: null,
        overview: null,
        posterPath: '/favorited-show.jpg',
        firstAirDate: null,
      },
      seasons: [],
    };
  }

  function buildMovieDetails() {
    return {
      tmdbId: MOVIE_TMDB_ID,
      imdbId: null,
      title: 'Favorited Movie',
      originalTitle: null,
      overview: null,
      posterPath: null,
      releaseDate: '2021-09-15',
      runtimeMinutes: 120,
    };
  }

  describe('the full favoriting journey', () => {
    let favoriteId: string;
    let movieFavoriteId: string;

    it('POST /api/v1/favorites creates a new favorite for a show (201)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed())
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(201);
      expect(favoriteResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as FavoriteResponse;
      expect(body).toMatchObject({ mediaType: 'show', tmdbId: SHOW_TMDB_ID, title: 'Favorited Show' });
      favoriteId = body.id;
    });

    it('re-POSTing the same (tmdbId, mediaType) is idempotent: 200, SAME id, no duplicate', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed())
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(200);
      expect((response.body as FavoriteResponse).id).toBe(favoriteId);
      await expect(prisma.favorite.count({ where: { id: favoriteId } })).resolves.toBe(1);
    });

    it('POST /api/v1/favorites creates a new favorite for a movie (201)', async () => {
      tmdbClient.getMovieDetails.mockResolvedValue(buildMovieDetails());

      const response = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed())
        .send({ tmdbId: MOVIE_TMDB_ID, mediaType: 'movie' });

      expect(response.status).toBe(201);
      movieFavoriteId = (response.body as FavoriteResponse).id;
    });

    it('GET /api/v1/favorites lists both favorites, enriched, createdAt DESC (movie first, most recent)', async () => {
      const response = await request(httpServer()).get('/api/v1/favorites').set(authed());

      expect(response.status).toBe(200);
      expect(listFavoritesResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as ListFavoritesResponse;
      const ids = body.items.map((item) => item.id);
      expect(ids).toContain(favoriteId);
      expect(ids).toContain(movieFavoriteId);
      expect(ids.indexOf(movieFavoriteId)).toBeLessThan(ids.indexOf(favoriteId));
    });

    it('DELETE /api/v1/favorites/:id removes the show favorite (204)', async () => {
      const response = await request(httpServer()).delete(`/api/v1/favorites/${favoriteId}`).set(authed());

      expect(response.status).toBe(204);
    });

    it('GET /api/v1/favorites no longer contains the deleted favorite', async () => {
      const response = await request(httpServer()).get('/api/v1/favorites').set(authed()).expect(200);

      const body = response.body as ListFavoritesResponse;
      expect(body.items.some((item) => item.id === favoriteId)).toBe(false);
    });

    it('DELETE /api/v1/favorites/:id on the now-deleted id returns 404', async () => {
      const response = await request(httpServer()).delete(`/api/v1/favorites/${favoriteId}`).set(authed());

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('FAVORITE_NOT_FOUND');
    });
  });

  describe('validation (400) before any catalog/DB call', () => {
    it('rejects POST /favorites with a missing tmdbId', async () => {
      const response = await request(httpServer()).post('/api/v1/favorites').set(authed()).send({ mediaType: 'show' });

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
      expect(tmdbClient.getShowDetails).not.toHaveBeenCalled();
    });

    it('rejects POST /favorites with an invalid mediaType', async () => {
      const response = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed())
        .send({ tmdbId: 1, mediaType: 'album' });

      expect(response.status).toBe(400);
    });

    it('rejects POST /favorites carrying a stray userId in the body (IDOR guard)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed())
        .send({ tmdbId: 1, mediaType: 'show', userId: 'someone-elses-id' });

      expect(response.status).toBe(400);
    });
  });

  describe('not-found (404) for an unknown-but-well-formed id, even for the caller\'s own account', () => {
    it('DELETE /favorites/:id on a well-formed but unknown favoriteId returns 404', async () => {
      const response = await request(httpServer())
        .delete('/api/v1/favorites/00000000-0000-7000-8000-000000000000')
        .set(authed());

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('FAVORITE_NOT_FOUND');
    });
  });

  describe('catalog failure propagation on add', () => {
    it('returns 404 (code MEDIA_NOT_FOUND) when TMDB has no such show', async () => {
      tmdbClient.getShowDetails.mockRejectedValue(new MediaNotFoundError());

      const response = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed())
        .send({ tmdbId: NOT_FOUND_SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('MEDIA_NOT_FOUND');
    });

    it('returns 503 (code TMDB_UNAVAILABLE) when TMDB is unreachable', async () => {
      tmdbClient.getShowDetails.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer())
        .post('/api/v1/favorites')
        .set(authed())
        .send({ tmdbId: UNAVAILABLE_SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(503);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });
  });
});

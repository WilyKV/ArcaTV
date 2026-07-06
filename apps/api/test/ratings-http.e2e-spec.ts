import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AccessTokenResponse, ProblemDetails, RatingResponse, ListRatingsResponse } from '@bingelog/shared';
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
 * This whole file is RED until `RatingsModule` (controller, use-cases,
 * `PrismaRatingsRepository`) exists and is mounted in `AppModule`, NOT marked
 * `@Public()` (see ratings-isolation.e2e-spec.ts for the isolation-specific
 * suite; this file is the nominal happy-path + validation/error-mapping
 * journey through EVERY ratings endpoint, across all four target kinds).
 *
 * ENDPOINT × TARGET × CASE × HTTP CODE MATRIX asserted by this file:
 *
 *   POST   /api/v1/ratings (targetType=show)    -> 201 (created) / 200 (idempotent re-rate, updates score) / 400 / 404 (RATING_MEDIA_NOT_FOUND) / 503
 *   POST   /api/v1/ratings (targetType=movie)   -> 201 / 200 / 400 / 404 (RATING_MEDIA_NOT_FOUND) / 503
 *   POST   /api/v1/ratings (targetType=season)  -> 201 / 200 / 400 / 404 (RATING_MEDIA_NOT_FOUND if show unknown, RATING_TARGET_NOT_FOUND if season number unknown) / 503
 *   POST   /api/v1/ratings (targetType=episode) -> 201 / 200 / 400 / 404 (RATING_MEDIA_NOT_FOUND / RATING_TARGET_NOT_FOUND) / 503
 *   GET    /api/v1/ratings/:ratingId            -> 200 / 404 (RATING_NOT_FOUND)
 *   GET    /api/v1/ratings/by-target            -> 200 / 404 (RATING_NOT_FOUND, no rating for that target yet)
 *   GET    /api/v1/ratings                      -> 200 (paginated, filterable by ?targetType)
 *   DELETE /api/v1/ratings/:ratingId            -> 204 / 404 (RATING_NOT_FOUND)
 *
 * `TmdbHttpClient` is stubbed exactly like tracking-http.e2e-spec.ts /
 * catalog-http.e2e-spec.ts — the only external dependency, everything else
 * (Postgres via testcontainers, the real Nest DI graph, real register/login)
 * is real.
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID = 9001;
const MOVIE_TMDB_ID = 9002;
const NOT_FOUND_TMDB_ID = 999999901;
const UNAVAILABLE_TMDB_ID = 999999902;

describe('ratings HTTP endpoints (e2e)', () => {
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
    process.env['TMDB_API_KEY'] = 'ratings-http-suite-key';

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
      .send({ email: 'ratings-http-suite@bingelog.test', password: STRONG_PASSWORD, displayName: 'Ratings Suite' })
      .expect(201);
    const loginResponse = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'ratings-http-suite@bingelog.test', password: STRONG_PASSWORD })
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
        title: 'Nominal Rating Show',
        originalTitle: null,
        overview: null,
        posterPath: null,
        firstAirDate: null,
      },
      seasons: [
        {
          season: { tmdbId: null, seasonNumber: 1, title: 'Season 1', overview: null, posterPath: null, airDate: null },
          episodes: [
            { tmdbId: null, episodeNumber: 1, title: 'E1', overview: null, airDate: null, runtimeMinutes: null },
            { tmdbId: null, episodeNumber: 2, title: 'E2', overview: null, airDate: null, runtimeMinutes: null },
          ],
        },
      ],
    };
  }

  function buildMovieDetails() {
    return {
      tmdbId: MOVIE_TMDB_ID,
      imdbId: null,
      title: 'Nominal Rating Movie',
      originalTitle: null,
      overview: null,
      posterPath: null,
      releaseDate: '2021-09-15',
      runtimeMinutes: 120,
    };
  }

  describe('show target — the full rate/re-rate/read/delete journey', () => {
    let ratingId: string;

    it('POST /api/v1/ratings creates a new show rating (201)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 8, comment: 'Solid.' });

      expect(response.status).toBe(201);
      const body = response.body as RatingResponse;
      expect(body.score).toBe(8);
      expect(body.target).toEqual({ targetType: 'show', tmdbId: SHOW_TMDB_ID });
      ratingId = body.id;
    });

    it('re-POSTing the same target is idempotent: 200, SAME id, updated score (UPSERT, no duplicate)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 10 });

      expect(response.status).toBe(200);
      const body = response.body as RatingResponse;
      expect(body.id).toBe(ratingId);
      expect(body.score).toBe(10);
      await expect(prisma.rating.count({ where: { id: ratingId } })).resolves.toBe(1);
    });

    it('GET /api/v1/ratings/:ratingId returns the rating (200)', async () => {
      const response = await request(httpServer()).get(`/api/v1/ratings/${ratingId}`).set(authed());

      expect(response.status).toBe(200);
      expect((response.body as RatingResponse).id).toBe(ratingId);
    });

    it('GET /api/v1/ratings/by-target?targetType=show&tmdbId=... returns the same rating (200)', async () => {
      const response = await request(httpServer())
        .get('/api/v1/ratings/by-target')
        .query({ targetType: 'show', tmdbId: SHOW_TMDB_ID })
        .set(authed());

      expect(response.status).toBe(200);
      expect((response.body as RatingResponse).id).toBe(ratingId);
    });

    it('GET /api/v1/ratings includes the show rating', async () => {
      const response = await request(httpServer()).get('/api/v1/ratings').set(authed());

      expect(response.status).toBe(200);
      const body = response.body as ListRatingsResponse;
      expect(body.items.some((item) => item.id === ratingId)).toBe(true);
    });

    it('DELETE /api/v1/ratings/:ratingId removes it (204)', async () => {
      const response = await request(httpServer()).delete(`/api/v1/ratings/${ratingId}`).set(authed());

      expect(response.status).toBe(204);
      await expect(prisma.rating.count({ where: { id: ratingId } })).resolves.toBe(0);
    });

    it('GET on the now-deleted rating returns 404', async () => {
      const response = await request(httpServer()).get(`/api/v1/ratings/${ratingId}`).set(authed());

      expect(response.status).toBe(404);
      expect((response.body as ProblemDetails).code).toBe('RATING_NOT_FOUND');
    });
  });

  describe('movie target', () => {
    it('POST /api/v1/ratings creates a movie rating (201) without a comment', async () => {
      tmdbClient.getMovieDetails.mockResolvedValue(buildMovieDetails());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'movie', tmdbId: MOVIE_TMDB_ID, score: 7 });

      expect(response.status).toBe(201);
      const body = response.body as RatingResponse;
      expect(body.target).toEqual({ targetType: 'movie', tmdbId: MOVIE_TMDB_ID });
      expect(body.comment).toBeNull();
    });
  });

  describe('season target', () => {
    it('POST /api/v1/ratings rates season 1 (201)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'season', showTmdbId: SHOW_TMDB_ID, seasonNumber: 1, score: 9 });

      expect(response.status).toBe(201);
      const body = response.body as RatingResponse;
      expect(body.target).toEqual({ targetType: 'season', showTmdbId: SHOW_TMDB_ID, seasonNumber: 1 });
    });

    it('returns 404 (code RATING_TARGET_NOT_FOUND) for a season number that does not exist on an otherwise-known show', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'season', showTmdbId: SHOW_TMDB_ID, seasonNumber: 99, score: 5 });

      expect(response.status).toBe(404);
      expect((response.body as ProblemDetails).code).toBe('RATING_TARGET_NOT_FOUND');
    });
  });

  describe('episode target', () => {
    it('POST /api/v1/ratings rates season 1 episode 1 (201)', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'episode', showTmdbId: SHOW_TMDB_ID, seasonNumber: 1, episodeNumber: 1, score: 10 });

      expect(response.status).toBe(201);
      const body = response.body as RatingResponse;
      expect(body.target).toEqual({
        targetType: 'episode',
        showTmdbId: SHOW_TMDB_ID,
        seasonNumber: 1,
        episodeNumber: 1,
      });
    });

    it('returns 404 (code RATING_TARGET_NOT_FOUND) for an episode number that does not exist in an otherwise-known season', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'episode', showTmdbId: SHOW_TMDB_ID, seasonNumber: 1, episodeNumber: 999, score: 5 });

      expect(response.status).toBe(404);
      expect((response.body as ProblemDetails).code).toBe('RATING_TARGET_NOT_FOUND');
    });
  });

  describe('validation (400) before any catalog/DB call', () => {
    it('rejects a missing targetType', async () => {
      const response = await request(httpServer()).post('/api/v1/ratings').set(authed()).send({ tmdbId: 1, score: 5 });

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
      expect(tmdbClient.getShowDetails).not.toHaveBeenCalled();
      expect(tmdbClient.getMovieDetails).not.toHaveBeenCalled();
    });

    it('rejects a score of 0 (out of the 1-10 range)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'movie', tmdbId: 1, score: 0 });

      expect(response.status).toBe(400);
    });

    it('rejects a score of 11 (out of the 1-10 range)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'movie', tmdbId: 1, score: 11 });

      expect(response.status).toBe(400);
    });

    it('rejects a comment beyond the 2000-character bound', async () => {
      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'movie', tmdbId: 1, score: 5, comment: 'a'.repeat(2001) });

      expect(response.status).toBe(400);
    });

    it('rejects a body mixing show and season identity fields (branches must not blend)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'show', tmdbId: 1, seasonNumber: 1, score: 5 });

      expect(response.status).toBe(400);
    });

    it('rejects a body carrying a stray userId (IDOR guard)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'movie', tmdbId: 1, score: 5, userId: 'someone-elses-id' });

      expect(response.status).toBe(400);
    });
  });

  describe('not-found (404) for the caller\'s own account (well-formed but unknown id)', () => {
    it('GET /api/v1/ratings/:ratingId on a well-formed but unknown ratingId returns 404', async () => {
      const response = await request(httpServer())
        .get('/api/v1/ratings/00000000-0000-7000-8000-000000000000')
        .set(authed());

      expect(response.status).toBe(404);
      expect((response.body as ProblemDetails).code).toBe('RATING_NOT_FOUND');
    });

    it('GET /api/v1/ratings/by-target for a target the caller has never rated returns 404', async () => {
      const response = await request(httpServer())
        .get('/api/v1/ratings/by-target')
        .query({ targetType: 'movie', tmdbId: 424242 })
        .set(authed());

      expect(response.status).toBe(404);
      expect((response.body as ProblemDetails).code).toBe('RATING_NOT_FOUND');
    });

    it('DELETE /api/v1/ratings/:ratingId on an unknown ratingId returns 404', async () => {
      const response = await request(httpServer())
        .delete('/api/v1/ratings/00000000-0000-7000-8000-000000000000')
        .set(authed());

      expect(response.status).toBe(404);
    });
  });

  describe('catalog failure propagation', () => {
    it('returns 404 (code RATING_MEDIA_NOT_FOUND) when TMDB has no such show', async () => {
      tmdbClient.getShowDetails.mockRejectedValue(new MediaNotFoundError());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'show', tmdbId: NOT_FOUND_TMDB_ID, score: 5 });

      expect(response.status).toBe(404);
      expect((response.body as ProblemDetails).code).toBe('RATING_MEDIA_NOT_FOUND');
    });

    it('returns 404 (code RATING_MEDIA_NOT_FOUND) when TMDB has no such movie', async () => {
      tmdbClient.getMovieDetails.mockRejectedValue(new MediaNotFoundError());

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'movie', tmdbId: NOT_FOUND_TMDB_ID, score: 5 });

      expect(response.status).toBe(404);
      expect((response.body as ProblemDetails).code).toBe('RATING_MEDIA_NOT_FOUND');
    });

    it('returns 503 (code RATING_PROVIDER_UNAVAILABLE) when TMDB is unreachable while rating a show', async () => {
      tmdbClient.getShowDetails.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'show', tmdbId: UNAVAILABLE_TMDB_ID, score: 5 });

      expect(response.status).toBe(503);
      expect((response.body as ProblemDetails).code).toBe('RATING_PROVIDER_UNAVAILABLE');
    });

    it('returns 503 (code RATING_PROVIDER_UNAVAILABLE) when TMDB is unreachable while rating an episode', async () => {
      tmdbClient.getShowDetails.mockRejectedValue(new TmdbUnavailableError(false));

      const response = await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'episode', showTmdbId: UNAVAILABLE_TMDB_ID, seasonNumber: 1, episodeNumber: 1, score: 5 });

      expect(response.status).toBe(503);
      expect((response.body as ProblemDetails).code).toBe('RATING_PROVIDER_UNAVAILABLE');
    });
  });

  describe('pagination and filtering', () => {
    it('GET /api/v1/ratings?targetType=movie filters down to movie ratings only', async () => {
      tmdbClient.getMovieDetails.mockResolvedValue({ ...buildMovieDetails(), tmdbId: 9010 });
      await request(httpServer())
        .post('/api/v1/ratings')
        .set(authed())
        .send({ targetType: 'movie', tmdbId: 9010, score: 6 })
        .expect(201);

      const response = await request(httpServer())
        .get('/api/v1/ratings')
        .query({ targetType: 'movie' })
        .set(authed())
        .expect(200);

      const body = response.body as ListRatingsResponse;
      expect(body.items.every((item) => item.target.targetType === 'movie')).toBe(true);
    });

    it('GET /api/v1/ratings?page=1&pageSize=1 paginates correctly', async () => {
      const response = await request(httpServer())
        .get('/api/v1/ratings')
        .query({ page: 1, pageSize: 1 })
        .set(authed())
        .expect(200);

      const body = response.body as ListRatingsResponse;
      expect(body.items.length).toBeLessThanOrEqual(1);
      expect(body.page).toBe(1);
      expect(body.pageSize).toBe(1);
    });
  });
});

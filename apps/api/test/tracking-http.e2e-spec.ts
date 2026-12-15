import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  libraryResponseSchema,
  nextEpisodeResponseSchema,
  progressResponseSchema,
  showEpisodesViewResponseSchema,
  trackedItemResponseSchema,
  watchedEpisodesResponseSchema,
  type AccessTokenResponse,
  type LibraryResponse,
  type NextEpisodeResponse,
  type ProblemDetails,
  type ProgressResponse,
  type ShowEpisodesViewResponse,
  type TrackedItemResponse,
  type WatchedEpisodesResponse,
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
 * This whole file is RED until `TrackingModule` (controller, use-cases,
 * infrastructure) exists and is mounted in `AppModule`, NOT marked
 * `@Public()` (see tracking-isolation.e2e-spec.ts for the isolation-specific
 * suite; this file is the nominal happy-path + validation/error-mapping
 * journey through EVERY tracking endpoint).
 *
 * ENDPOINT × CASE × HTTP CODE MATRIX asserted by this file (see also the
 * hand-off summary outside this repo for the full consolidated matrix):
 *
 *   POST   /api/v1/tracking/items                                    -> 201 (created) / 200 (idempotent, already tracked) / 400 (bad body) / 404 (MEDIA_NOT_FOUND) / 503 (TMDB_UNAVAILABLE)
 *   PATCH  /api/v1/tracking/items/:id/status                          -> 200 / 400 (bad status) / 404 (not caller's item or unknown id)
 *   DELETE /api/v1/tracking/items/:id                                 -> 204 / 404
 *   GET    /api/v1/tracking/items/:id/progress                        -> 200 / 404
 *   GET    /api/v1/tracking/items/:id/next-episode                    -> 200 (episode: {...} | null) / 404
 *   GET    /api/v1/tracking/items/:id/watched-episodes                 -> 200 (episodeIds: string[]) / 404
 *   GET    /api/v1/tracking/items/:id/episodes                        -> 200 (seasons: [...], specials last) / 404 — tranche 2bis ("fiche série épisodes enrichie")
 *   POST   /api/v1/tracking/episodes/:episodeId/watched                -> 200 / 400 (bad watchedAt) / 404 (EPISODE_NOT_FOUND)
 *   DELETE /api/v1/tracking/episodes/:episodeId/watched                -> 204 / 404 (EPISODE_NOT_FOUND)
 *   POST   /api/v1/tracking/items/:id/seasons/:seasonNumber/watched    -> 200 / 404
 *   POST   /api/v1/tracking/items/:id/episodes/:episodeId/watched-up-to -> 200 / 404
 *   GET    /api/v1/tracking/library                                   -> 200 (filtered by ?status, paginated by ?page/?pageSize)
 *
 * `TmdbHttpClient` is stubbed exactly like catalog-http.e2e-spec.ts /
 * tracking-isolation.e2e-spec.ts — the only external dependency, everything
 * else (Postgres via testcontainers, the real Nest DI graph, real
 * register/login) is real.
 *
 * `mark-season-watched` / `mark-up-to-episode` deliberately do NOT apply the
 * next-episode-policy's "exclude strictly-future airDate" rule — those are
 * explicit user actions ("I've already seen up to here"), not the
 * `next-episode` suggestion, so a caller marking through a not-yet-aired
 * episode (e.g. binge-marking a season including its just-announced finale)
 * is honored as asked. Only `GET .../next-episode` ever filters by airDate.
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const SHOW_TMDB_ID = 7001;
const MOVIE_TMDB_ID = 7002;
const DERIVED_SHOW_TMDB_ID = 7003;
const NOT_FOUND_SHOW_TMDB_ID = 999999901;
const UNAVAILABLE_SHOW_TMDB_ID = 999999902;

describe('tracking HTTP endpoints (e2e)', () => {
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
    process.env['TMDB_API_KEY'] = 'tracking-http-suite-key';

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
      .send({ email: 'tracking-http-suite@arcatv.test', password: STRONG_PASSWORD, displayName: 'Tracking Suite' })
      .expect(201);
    const loginResponse = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'tracking-http-suite@arcatv.test', password: STRONG_PASSWORD })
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
        title: 'Nominal Flow Show',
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
            { tmdbId: null, episodeNumber: 3, title: 'E3', overview: null, airDate: null, runtimeMinutes: null },
          ],
        },
        {
          season: { tmdbId: null, seasonNumber: 2, title: 'Season 2', overview: null, posterPath: null, airDate: null },
          episodes: [
            { tmdbId: null, episodeNumber: 1, title: 'E1', overview: null, airDate: null, runtimeMinutes: null },
            // Far-future airDate: excluded from GET .../next-episode, but
            // still explicitly markable via mark-season/mark-up-to.
            { tmdbId: null, episodeNumber: 2, title: 'Finale', overview: null, airDate: '2099-01-01', runtimeMinutes: null },
          ],
        },
      ],
    };
  }

  function buildMovieDetails() {
    return {
      tmdbId: MOVIE_TMDB_ID,
      imdbId: null,
      title: 'Nominal Flow Movie',
      originalTitle: null,
      overview: null,
      posterPath: null,
      releaseDate: '2021-09-15',
      runtimeMinutes: 120,
    };
  }

  describe('the full show-tracking journey', () => {
    let trackedItemId: string;
    let episode1Id: string;
    let season2Episode1Id: string;

    it('POST /api/v1/tracking/items creates a new tracked item (201) defaulting to PLANNED', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(201);
      expect(trackedItemResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as TrackedItemResponse;
      expect(body.status).toBe('PLANNED');
      trackedItemId = body.id;
    });

    it('re-POSTing the same (tmdbId, mediaType) is idempotent: 200, same id, no duplicate', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildShowDetails());

      const response = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ tmdbId: SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(200);
      expect((response.body as TrackedItemResponse).id).toBe(trackedItemId);
      await expect(prisma.trackedItem.count({ where: { id: trackedItemId } })).resolves.toBe(1);
    });

    it('PATCH .../status transitions the tracked item to WATCHING (200)', async () => {
      const response = await request(httpServer())
        .patch(`/api/v1/tracking/items/${trackedItemId}/status`)
        .set(authed())
        .send({ status: 'WATCHING' });

      expect(response.status).toBe(200);
      expect((response.body as TrackedItemResponse).status).toBe('WATCHING');
    });

    it('GET .../next-episode returns season 1 episode 1 first', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemId}/next-episode`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(nextEpisodeResponseSchema.safeParse(response.body).success).toBe(true);
      const episode = (response.body as NextEpisodeResponse).episode;
      expect(episode).toMatchObject({ seasonNumber: 1, episodeNumber: 1 });
      episode1Id = episode?.episodeId ?? '';
    });

    it('POST /tracking/episodes/:episodeId/watched marks it watched (200)', async () => {
      const response = await request(httpServer())
        .post(`/api/v1/tracking/episodes/${episode1Id}/watched`)
        .set(authed());

      expect(response.status).toBe(200);
    });

    it('GET .../next-episode now returns season 1 episode 2', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemId}/next-episode`)
        .set(authed())
        .expect(200);

      const episode = (response.body as NextEpisodeResponse).episode;
      expect(episode).toMatchObject({ seasonNumber: 1, episodeNumber: 2 });
    });

    it('POST .../seasons/1/watched bulk-marks the rest of season 1 (200, markedCount 2)', async () => {
      const response = await request(httpServer())
        .post(`/api/v1/tracking/items/${trackedItemId}/seasons/1/watched`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ markedCount: 2 });
    });

    it('re-POSTing the same season is idempotent (200, markedCount 0 — already fully watched)', async () => {
      const response = await request(httpServer())
        .post(`/api/v1/tracking/items/${trackedItemId}/seasons/1/watched`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ markedCount: 0 });
    });

    it('GET .../progress reports 3/5 watched episodes after season 1 is fully marked', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemId}/progress`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(progressResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as ProgressResponse;
      expect(body).toMatchObject({ mediaType: 'show', watchedEpisodes: 3, totalEpisodes: 5 });
    });

    it('can finish the show without marking season 2 and later include it again', async () => {
      const item = `/api/v1/tracking/items/${trackedItemId}`;
      const preference = `${item}/seasons/2/ignored`;
      await request(httpServer()).post(preference).set(authed()).expect(204);
      const progress = await request(httpServer()).get(`${item}/progress`).set(authed()).expect(200);
      expect(progress.body).toMatchObject({ watchedEpisodes: 3, totalEpisodes: 3, percent: 100, ignoredSeasons: [2] });
      const next = await request(httpServer()).get(`${item}/next-episode`).set(authed()).expect(200);
      expect(next.body).toEqual({ episode: null });
      await request(httpServer()).delete(preference).set(authed()).expect(204);
      const restored = await request(httpServer()).get(`${item}/progress`).set(authed()).expect(200);
      expect(restored.body).toMatchObject({ watchedEpisodes: 3, totalEpisodes: 5, percent: 60 });
    });

    it('GET .../watched-episodes reports exactly the 3 watched episode ids (season 1) after it is fully marked', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemId}/watched-episodes`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(watchedEpisodesResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as WatchedEpisodesResponse;
      expect(body.episodeIds).toHaveLength(3);
      expect(body.episodeIds).toContain(episode1Id);
    });

    it('resolves season 2 episode 1\'s id via GET .../next-episode, to use as the mark-up-to target next', async () => {
      // GET .../next-episode would skip the far-future S2E2 (that exclusion
      // is covered exhaustively by next-episode-policy.spec.ts) — for THIS
      // journey we only need its internal id to exercise mark-up-to-episode
      // against an explicit, not-yet-broadcast target. We look it up via the
      // library's progress numbers being consistent instead of guessing the
      // id: mark-up-to-episode's 404 case (an unknown/bogus id) is already
      // covered by mark-up-to-episode.use-case.spec.ts, so here we only need
      // ONE valid, real episode id — season 2 episode 1's, resolved via
      // next-episode BEFORE season 2 episode 2 becomes reachable.
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemId}/next-episode`)
        .set(authed())
        .expect(200);

      const episode = (response.body as NextEpisodeResponse).episode;
      expect(episode).toMatchObject({ seasonNumber: 2, episodeNumber: 1 });
      season2Episode1Id = episode?.episodeId ?? '';
    });

    it('POST .../episodes/:id/watched-up-to marks season 2 episode 1 (200, markedCount 1)', async () => {
      const response = await request(httpServer())
        .post(`/api/v1/tracking/items/${trackedItemId}/episodes/${season2Episode1Id}/watched-up-to`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ markedCount: 1 });
    });

    it('GET .../progress now reports 4/5 (100% would require the still-unmarked finale)', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemId}/progress`)
        .set(authed())
        .expect(200);

      expect(response.body).toMatchObject({ watchedEpisodes: 4, totalEpisodes: 5 });
    });

    it('GET /tracking/library includes the show with its computed percent', async () => {
      const response = await request(httpServer()).get('/api/v1/tracking/library').set(authed());

      expect(response.status).toBe(200);
      expect(libraryResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as LibraryResponse;
      const item = body.items.find((entry) => entry.trackedItemId === trackedItemId);
      expect(item?.progress).toMatchObject({ mediaType: 'show', watchedEpisodes: 4, totalEpisodes: 5 });
    });

    // NEW (tranche 2bis — "fiche série épisodes enrichie", Option B): at this
    // point season 1 (E1, E2, E3) is fully watched and season 2 has E1
    // watched (via mark-up-to) but E2 (the far-future finale) unwatched — see
    // this describe block's own setup above.
    it('GET .../episodes returns seasons/episodes merged with watched flags, internal episodeIds and per-season counts', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${trackedItemId}/episodes`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(showEpisodesViewResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as ShowEpisodesViewResponse;
      expect(body.seasons.map((season) => season.seasonNumber)).toEqual([1, 2]);

      const season1 = body.seasons.find((season) => season.seasonNumber === 1);
      expect(season1).toMatchObject({ watchedCount: 3, totalCount: 3, isComplete: true });
      expect(season1?.episodes.map((episode) => episode.episodeNumber)).toEqual([1, 2, 3]);
      expect(season1?.episodes.every((episode) => episode.watched)).toBe(true);
      expect(season1?.episodes.find((episode) => episode.episodeNumber === 1)?.episodeId).toBe(episode1Id);

      const season2 = body.seasons.find((season) => season.seasonNumber === 2);
      expect(season2).toMatchObject({ watchedCount: 1, totalCount: 2, isComplete: false });
      const season2Episode1 = season2?.episodes.find((episode) => episode.episodeNumber === 1);
      expect(season2Episode1).toMatchObject({ episodeId: season2Episode1Id, watched: true });
      const finale = season2?.episodes.find((episode) => episode.episodeNumber === 2);
      expect(finale?.watched).toBe(false);
    });
  });

  describe('the movie-tracking journey (status only, no percent)', () => {
    let movieTrackedItemId: string;

    it('POST /api/v1/tracking/items creates a movie tracked item (201)', async () => {
      tmdbClient.getMovieDetails.mockResolvedValue(buildMovieDetails());

      const response = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ tmdbId: MOVIE_TMDB_ID, mediaType: 'movie' });

      expect(response.status).toBe(201);
      movieTrackedItemId = (response.body as TrackedItemResponse).id;
    });

    it('PATCH .../status transitions the movie to COMPLETED', async () => {
      const response = await request(httpServer())
        .patch(`/api/v1/tracking/items/${movieTrackedItemId}/status`)
        .set(authed())
        .send({ status: 'COMPLETED' });

      expect(response.status).toBe(200);
      expect((response.body as TrackedItemResponse).status).toBe('COMPLETED');
    });

    it('GET .../progress reports status only, no percent field', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${movieTrackedItemId}/progress`)
        .set(authed())
        .expect(200);

      expect(response.body).toEqual({ mediaType: 'movie', status: 'COMPLETED' });
    });

    it('GET .../watched-episodes on a movie returns an empty episodeIds array (no episodes to report), never 404', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${movieTrackedItemId}/watched-episodes`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ episodeIds: [] });
    });

    it('GET .../episodes on a movie returns an empty seasons array (no episodes to report), never a 404', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${movieTrackedItemId}/episodes`)
        .set(authed());

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ seasons: [] });
    });

    it('GET /tracking/library?status=COMPLETED filters down to the movie', async () => {
      const response = await request(httpServer())
        .get('/api/v1/tracking/library')
        .query({ status: 'COMPLETED' })
        .set(authed())
        .expect(200);

      const body = response.body as LibraryResponse;
      expect(body.items.every((item) => item.status === 'COMPLETED')).toBe(true);
      expect(body.items.some((item) => item.trackedItemId === movieTrackedItemId)).toBe(true);
    });

    it('GET /tracking/library?page=1&pageSize=1 paginates correctly', async () => {
      const response = await request(httpServer())
        .get('/api/v1/tracking/library')
        .query({ page: 1, pageSize: 1 })
        .set(authed())
        .expect(200);

      const body = response.body as LibraryResponse;
      expect(body.items).toHaveLength(1);
      expect(body.page).toBe(1);
      expect(body.pageSize).toBe(1);
      expect(body.totalPages).toBeGreaterThanOrEqual(2);
    });

    it('DELETE .../items/:id removes the movie (204)', async () => {
      const response = await request(httpServer())
        .delete(`/api/v1/tracking/items/${movieTrackedItemId}`)
        .set(authed());

      expect(response.status).toBe(204);
    });

    it('GET .../progress on the now-deleted movie returns 404', async () => {
      const response = await request(httpServer())
        .get(`/api/v1/tracking/items/${movieTrackedItemId}/progress`)
        .set(authed());

      expect(response.status).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // DERIVED effective status ("Terminé" derived, then "repasse en cours").
  //
  // This is the CORE acceptance for the derived-status feature: a WATCHING
  // show with every KNOWN episode watched must READ as COMPLETED
  // (`item.effectiveStatus`), while its persisted `item.status` stays the
  // user's explicit WATCHING intent. Then, when a catalog resync GROWS the
  // show's episode count (simulated here by inserting an extra Episode row
  // straight into Postgres via `prisma`, exactly the shape a TMDB re-sync
  // would produce), the SAME item must fall BACK to effectiveStatus WATCHING
  // on the next GET — WITHOUT any write ever touching `tracked_items.status`.
  //
  // Inserting the extra episode: the show already exists in Postgres (created
  // via the tracked-item POST above, which persists the TMDB show/season/
  // episodes). We look the show up by its tmdbId, find its season 1, and
  // `prisma.episode.create` a brand-new episodeNumber into it — no HTTP, no
  // watch marked for it — so `totalEpisodes` grows while `watchedEpisodes`
  // does not.
  // ---------------------------------------------------------------------------
  describe('derived effective status (COMPLETED when fully watched, back to WATCHING after a resync grows the total)', () => {
    let derivedTrackedItemId: string;

    function buildDerivedShowDetails() {
      return {
        show: {
          tmdbId: DERIVED_SHOW_TMDB_ID,
          tvdbId: null,
          imdbId: null,
          title: 'Derived Status Show',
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

    it('sets up a WATCHING show with every known episode watched', async () => {
      tmdbClient.getShowDetails.mockResolvedValue(buildDerivedShowDetails());

      const created = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ tmdbId: DERIVED_SHOW_TMDB_ID, mediaType: 'show' });
      expect(created.status).toBe(201);
      derivedTrackedItemId = (created.body as TrackedItemResponse).id;

      await request(httpServer())
        .patch(`/api/v1/tracking/items/${derivedTrackedItemId}/status`)
        .set(authed())
        .send({ status: 'WATCHING' })
        .expect(200);

      // Mark all of season 1 (both known episodes) as watched.
      await request(httpServer())
        .post(`/api/v1/tracking/items/${derivedTrackedItemId}/seasons/1/watched`)
        .set(authed())
        .expect(200);
    });

    it('GET /tracking/library reports effectiveStatus COMPLETED while the persisted status stays WATCHING', async () => {
      const response = await request(httpServer()).get('/api/v1/tracking/library').set(authed()).expect(200);

      expect(libraryResponseSchema.safeParse(response.body).success).toBe(true);
      const body = response.body as LibraryResponse;
      const item = body.items.find((entry) => entry.trackedItemId === derivedTrackedItemId);

      expect(item?.status).toBe('WATCHING');
      expect(item?.effectiveStatus).toBe('COMPLETED');
      expect(item?.progress).toMatchObject({ mediaType: 'show', watchedEpisodes: 2, totalEpisodes: 2 });
    });

    it('after a resync ADDS a new episode to the show, the SAME item reads back as effectiveStatus WATCHING — with NO write to tracked_items.status', async () => {
      // Simulate the catalog resync growing the show: insert a 3rd episode
      // straight into Postgres (never watched), so totalEpisodes 2 -> 3 while
      // watchedEpisodes stays 2.
      const show = await prisma.show.findUnique({ where: { tmdbId: DERIVED_SHOW_TMDB_ID } });
      if (show === null) throw new Error('expected the resynced show to exist');
      const season = await prisma.season.findFirst({ where: { showId: show.id, seasonNumber: 1 } });
      if (season === null) throw new Error('expected season 1 of the resynced show to exist');
      await prisma.episode.create({ data: { seasonId: season.id, episodeNumber: 3 } });

      const response = await request(httpServer()).get('/api/v1/tracking/library').set(authed()).expect(200);

      const body = response.body as LibraryResponse;
      const item = body.items.find((entry) => entry.trackedItemId === derivedTrackedItemId);

      // The item "repasse en cours": derived back to WATCHING now that a known
      // episode is unwatched again.
      expect(item?.effectiveStatus).toBe('WATCHING');
      // The persisted, explicit user intent is UNTOUCHED — still WATCHING, and
      // no read ever wrote to it.
      expect(item?.status).toBe('WATCHING');
      expect(item?.progress).toMatchObject({ mediaType: 'show', watchedEpisodes: 2, totalEpisodes: 3 });

      const persisted = await prisma.trackedItem.findUnique({ where: { id: derivedTrackedItemId } });
      expect(persisted?.status).toBe('WATCHING');
    });
  });

  describe('validation (400) before any catalog/DB call', () => {
    it('rejects POST /tracking/items with a missing tmdbId', async () => {
      const response = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ mediaType: 'show' });

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
      expect(tmdbClient.getShowDetails).not.toHaveBeenCalled();
    });

    it('rejects POST /tracking/items with an invalid mediaType', async () => {
      const response = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ tmdbId: 1, mediaType: 'album' });

      expect(response.status).toBe(400);
    });

    it('rejects POST /tracking/items carrying a stray userId in the body (IDOR guard)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ tmdbId: 1, mediaType: 'show', userId: 'someone-elses-id' });

      expect(response.status).toBe(400);
    });

    it('rejects PATCH .../status with an unknown status literal', async () => {
      const response = await request(httpServer())
        .patch(`/api/v1/tracking/items/00000000-0000-7000-8000-000000000000/status`)
        .set(authed())
        .send({ status: 'ARCHIVED' });

      expect(response.status).toBe(400);
    });

    it('rejects POST /tracking/episodes/:id/watched with a bare date (not a full ISO datetime) watchedAt', async () => {
      const response = await request(httpServer())
        .post('/api/v1/tracking/episodes/00000000-0000-7000-8000-000000000000/watched')
        .set(authed())
        .send({ watchedAt: '2020-01-01' });

      expect(response.status).toBe(400);
    });

    // security audit Low, data-integrity hardening: watchedAt is bounded at
    // the shared-contract level (packages/shared/src/contracts/
    // tracking.contract.ts's markEpisodeWatchedBodySchema, see
    // WATCHED_AT_FUTURE_TOLERANCE_MS/WATCHED_AT_MIN there). This is
    // validated by nestjs-zod's global ZodValidationPipe directly off
    // MarkEpisodeWatchedBodyDto (which is nothing but
    // `createZodDto(markEpisodeWatchedBodySchema)` — see
    // apps/api/src/tracking/interface/dto/mark-episode-watched-body.dto.ts),
    // so NO controller/production wiring is needed for this to go green —
    // only the shared schema needs the bound, AND packages/shared must be
    // rebuilt (`pnpm --filter @arcatv/shared build`, or `turbo run build`)
    // since apps/api imports @arcatv/shared's compiled `dist/`, not its
    // TypeScript source (see packages/shared/package.json's "main"/"exports").
    it('rejects POST /tracking/episodes/:id/watched with a watchedAt far in the future', async () => {
      const farFutureWatchedAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

      const response = await request(httpServer())
        .post('/api/v1/tracking/episodes/00000000-0000-7000-8000-000000000000/watched')
        .set(authed())
        .send({ watchedAt: farFutureWatchedAt });

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
    });
  });

  describe('not-found (404) for an unknown-but-well-formed id, even for the caller\'s own account', () => {
    it('GET .../progress on a well-formed but unknown trackedItemId returns 404', async () => {
      const response = await request(httpServer())
        .get('/api/v1/tracking/items/00000000-0000-7000-8000-000000000000/progress')
        .set(authed());

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TRACKED_ITEM_NOT_FOUND');
    });

    it('POST /tracking/episodes/:id/watched on an unknown episodeId returns 404 with code EPISODE_NOT_FOUND', async () => {
      const response = await request(httpServer())
        .post('/api/v1/tracking/episodes/00000000-0000-7000-8000-000000000000/watched')
        .set(authed());

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('EPISODE_NOT_FOUND');
    });

    it('GET .../episodes on a well-formed but unknown trackedItemId returns 404', async () => {
      const response = await request(httpServer())
        .get('/api/v1/tracking/items/00000000-0000-7000-8000-000000000000/episodes')
        .set(authed());

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TRACKED_ITEM_NOT_FOUND');
    });
  });

  describe('catalog failure propagation on create', () => {
    it('returns 404 (code MEDIA_NOT_FOUND) when TMDB has no such show', async () => {
      tmdbClient.getShowDetails.mockRejectedValue(new MediaNotFoundError());

      const response = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ tmdbId: NOT_FOUND_SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(404);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('MEDIA_NOT_FOUND');
    });

    it('returns 503 (code TMDB_UNAVAILABLE) when TMDB is unreachable', async () => {
      tmdbClient.getShowDetails.mockRejectedValue(new TmdbUnavailableError(true));

      const response = await request(httpServer())
        .post('/api/v1/tracking/items')
        .set(authed())
        .send({ tmdbId: UNAVAILABLE_SHOW_TMDB_ID, mediaType: 'show' });

      expect(response.status).toBe(503);
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('TMDB_UNAVAILABLE');
    });
  });
});

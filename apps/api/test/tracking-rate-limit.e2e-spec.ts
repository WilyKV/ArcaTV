import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AccessTokenResponse, ProblemDetails } from '@bingelog/shared';
import { describe, expect, it, jest, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER (security audit Medium)
// ============================================================================
// TrackingController currently carries NO rate limiting at all — no
// `@UseGuards(ThrottlerGuard)`, no `@Throttle`, anywhere in
// apps/api/src/tracking/interface/tracking.controller.ts, and
// TrackingModule doesn't even import `ThrottlerModule` (contrast with
// AccountModule/CatalogModule — see throttler.config.ts). Target: a
// dedicated named throttler, generous but non-zero, on every MUTATION route
// only. GET routes may stay unthrottled (this is the "at minimum" bar the
// audit asked for).
//
// 1) Add a THIRD (well, fourth counting 'catalog-detail') named throttler to
//    the shared `THROTTLER_CONFIG` array in
//    apps/api/src/common/throttler/throttler.config.ts:
//
//      { name: 'tracking-mutation', ttl: 60_000, limit: 120 }
//
//    Budget rationale (documented, not load-tested — same convention as
//    every other named throttler in this file): 120/60s/IP is deliberately
//    more generous than catalog's budgets, because tracking mutations
//    (marking an episode watched, bulk-marking a season, etc.) are
//    legitimately frequent during a normal binge-watching session — but the
//    budget must stay non-zero and finite: today ANY authenticated user can
//    fire an unbounded number of writes per second against this module with
//    zero backpressure, a DoS / write-amplification vector against Postgres
//    that the audit flagged Medium.
//
// 2) `TrackingModule` (apps/api/src/tracking/interface/tracking.module.ts)
//    must import `ThrottlerModule.forRoot(THROTTLER_CONFIG)` — it does not
//    today, so `ThrottlerGuard` has no `THROTTLER_OPTIONS`/`ThrottlerStorage`
//    provider to resolve in this module's own DI graph. Pass the SAME
//    `THROTTLER_CONFIG` constant AccountModule/CatalogModule already use
//    (not a fresh options object) — see throttler.config.ts's doc comment
//    for exactly why identical-options-by-value is what lets three separate
//    `forRoot()` calls collapse into one shared global `ThrottlerModule`
//    instance once composed under `AppModule`, instead of three competing
//    ones that silently apply the wrong budget to the wrong route.
//
// 3) Guard EXACTLY these 7 mutation handlers in tracking.controller.ts with:
//
//      @UseGuards(ThrottlerGuard)
//      @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
//      @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true })
//
//    - createTrackedItem          (POST   items)
//    - updateTrackedItemStatus    (PATCH  items/:trackedItemId/status)
//    - deleteTrackedItem          (DELETE items/:trackedItemId)
//    - markEpisodeWatched         (POST   episodes/:episodeId/watched)
//    - unmarkEpisodeWatched       (DELETE episodes/:episodeId/watched)
//    - markSeasonWatched          (POST   items/:trackedItemId/seasons/:seasonNumber/watched)
//    - markUpToEpisode            (POST   items/:trackedItemId/episodes/:episodeId/watched-up-to)
//
//    The `@SkipThrottle` is not optional, same reasoning as catalog/account:
//    `ThrottlerGuard` evaluates EVERY named throttler registered app-wide
//    against every route it guards unless that route explicitly skips it —
//    without skipping `default` (20/60s), a mutation route would trip 429 at
//    request 21 instead of the intended 121st.
//
// 4) Do NOT add `@UseGuards(ThrottlerGuard)` to `getProgress`, `getNextEpisode`
//    or `listLibrary` — leave them exactly as they are today. No guard means
//    no throttling at all for those three, which satisfies "at minimum,
//    throttle the mutations" without inventing a read budget nobody asked
//    for yet.
//
// 5) Per-handler keying (documented already in throttler.config.ts /
//    catalog-rate-limit.e2e-spec.ts, repeated here for this ticket): even
//    though all 7 mutation handlers above share the SAME named throttler
//    (`tracking-mutation`) with the SAME limit/ttl, `@nestjs/throttler`'s
//    default key includes the controller class + handler name — so each of
//    the 7 gets its OWN independent 120-req/60s counter. This file only
//    drives `markEpisodeWatched`'s bucket to 429; it does not need to repeat
//    the same mechanics for the other 6 (already exhaustively covered, for
//    the analogous catalog-detail case, by catalog-rate-limit.e2e-spec.ts).
// ============================================================================

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';
const TRACKING_MUTATION_RATE_LIMIT_MAX = 120;
const REGISTER_RATE_LIMIT_MAX = 15;

// Well-formed but non-existent ids: every request against them resolves to a
// fast 404 (EPISODE_NOT_FOUND), with no DB writes and no TMDB call — ideal
// for flooding a mutation route's budget without any nominal-flow fixture
// data. Two distinct ids target two distinct HANDLERS (watched vs.
// unwatched), not two distinct resources.
const UNKNOWN_EPISODE_ID = '00000000-0000-7000-8000-000000000000';
const UNKNOWN_EPISODE_ID_2 = '00000000-0000-7000-8000-000000000001';

describe('tracking mutation rate limiting (security audit Medium) — integration', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;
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
    process.env['TMDB_API_KEY'] = 'test-tmdb-key-not-used-in-production';

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // Unused by any test below (no route here reaches TMDB), but stubbed so
    // module compilation never risks a real network call.
    const tmdbClient = {
      searchByTitle: jest.fn(() => Promise.resolve({ page: 1, totalPages: 0, totalResults: 0, results: [] })),
      getShowDetails: jest.fn(),
      getMovieDetails: jest.fn(),
      findByExternalId: jest.fn(),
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

    // Consumes 1 request from /auth/register's OWN budget — accounted for
    // below wherever a test floods /auth/register (see its "-1" comment).
    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/register')
      .send({
        email: 'tracking-rate-limit-suite@bingelog.test',
        password: STRONG_PASSWORD,
        displayName: 'Tracking Rate Limit Suite',
      })
      .expect(201);
    const loginResponse = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'tracking-rate-limit-suite@bingelog.test', password: STRONG_PASSWORD })
      .expect(200);
    accessToken = (loginResponse.body as AccessTokenResponse).accessToken;
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
    await container.stop();
  });

  function httpServer(): Parameters<typeof request>[0] {
    return app.getHttpServer() as Parameters<typeof request>[0];
  }

  function authed(): { Authorization: string } {
    return { Authorization: `Bearer ${accessToken}` };
  }

  // --------------------------------------------------------------------------
  // NOTE ON TEST ORDERING (important — do not reorder carelessly, same
  // convention as catalog-rate-limit.e2e-spec.ts): one Nest app for the whole
  // file (one `beforeAll`), so `@nestjs/throttler`'s in-memory storage
  // persists across every `it` block below, keyed per (controller+handler,
  // IP, throttler name). Tests are ordered so that:
  //   1. The FIRST test floods /auth/register (its own budget) and proves
  //      that flood doesn't affect `markEpisodeWatched`'s tracking-mutation
  //      bucket — consuming exactly 1 request from that bucket in the
  //      process (accounted for by the SECOND test's own "-1" loop count).
  //   2. The SECOND test then drives `markEpisodeWatched`'s own
  //      tracking-mutation bucket to 429 — the main assertion of this file.
  //   3. Subsequent tests run against the now-exhausted state to prove the
  //      exhaustion doesn't leak into /auth/*, /catalog/*, a DIFFERENT
  //      tracking mutation handler, or any tracking GET route.
  // --------------------------------------------------------------------------

  it(
    `flooding /auth/register past its own budget (${REGISTER_RATE_LIMIT_MAX}/60s) does not throttle POST /tracking/episodes/:id/watched (symmetry)`,
    async () => {
      // -1: beforeAll already consumed 1 request from /auth/register's own
      // bucket (the suite's own registration) — looping the full
      // REGISTER_RATE_LIMIT_MAX here would overshoot by one and trip 429 a
      // request early, inside this "must not be 429" loop.
      for (let attempt = 0; attempt < REGISTER_RATE_LIMIT_MAX - 1; attempt += 1) {
        const response = await request(httpServer())
          .post('/api/v1/auth/register')
          .send({
            email: `tracking-rate-limit-symmetry-register-${attempt}@bingelog.test`,
            password: STRONG_PASSWORD,
            displayName: 'Rate Limit Symmetry Probe',
          });
        expect(response.status).not.toBe(429);
      }

      const throttledRegisterResponse = await request(httpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'tracking-rate-limit-symmetry-register-overflow@bingelog.test',
          password: STRONG_PASSWORD,
          displayName: 'Rate Limit Symmetry Probe',
        });
      expect(throttledRegisterResponse.status).toBe(429);

      // /auth/register's own budget is now exhausted. A tracking mutation
      // route must still respond on its own merits — this single call also
      // deliberately consumes 1 request from markEpisodeWatched's OWN
      // tracking-mutation bucket (accounted for by the next test's "-1").
      const watchedResponse = await request(httpServer())
        .post(`/api/v1/tracking/episodes/${UNKNOWN_EPISODE_ID}/watched`)
        .set(authed());
      expect(watchedResponse.status).not.toBe(429);

      const catalogSearchResponse = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'tracking-symmetry-probe' });
      expect(catalogSearchResponse.status).not.toBe(429);
    },
    60_000,
  );

  it(
    `returns 429 (problem+json) once more than ${TRACKING_MUTATION_RATE_LIMIT_MAX} POST /tracking/episodes/:id/watched requests arrive from the same IP within 60s (dedicated tracking-mutation budget, security audit Medium)`,
    async () => {
      // -1: the symmetry test above already consumed 1 request from this
      // same bucket (see its NOTE).
      for (let attempt = 0; attempt < TRACKING_MUTATION_RATE_LIMIT_MAX - 1; attempt += 1) {
        const response = await request(httpServer())
          .post(`/api/v1/tracking/episodes/${UNKNOWN_EPISODE_ID}/watched`)
          .set(authed());
        expect(response.status).not.toBe(429);
      }

      const throttledResponse = await request(httpServer())
        .post(`/api/v1/tracking/episodes/${UNKNOWN_EPISODE_ID}/watched`)
        .set(authed());

      expect(throttledResponse.status).toBe(429);
      expect(throttledResponse.headers['content-type']).toContain('application/problem+json');
      const body = throttledResponse.body as ProblemDetails;
      expect(body.status).toBe(429);
    },
    60_000,
  );

  it(
    'exhausting tracking-mutation does not throttle /auth/login or /catalog/search (non-regression — independent named throttlers)',
    async () => {
      // By this point, POST /tracking/episodes/:id/watched is returning 429
      // for this IP. /auth/login and /catalog/search have never been
      // touched in this file — each must still be answered on its own
      // merits, never inheriting a 429 from the tracking-mutation flood.
      const loginResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'tracking-rate-limit-non-regression-probe@bingelog.test', password: 'irrelevant-9!' });
      expect(loginResponse.status).not.toBe(429);

      const catalogSearchResponse = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'tracking-non-regression-probe' });
      expect(catalogSearchResponse.status).not.toBe(429);
    },
    60_000,
  );

  it('exhausting markEpisodeWatched\'s tracking-mutation bucket does not throttle a different tracking mutation handler (per-handler keying, non-regression)', async () => {
    // DELETE .../episodes/:id/watched (unmarkEpisodeWatched) shares the same
    // named throttler + budget as markEpisodeWatched but is a DIFFERENT
    // handler — `@nestjs/throttler` keys per (controller+handler, IP, name),
    // so its own bucket must still be untouched even though
    // markEpisodeWatched's is fully exhausted above.
    const response = await request(httpServer())
      .delete(`/api/v1/tracking/episodes/${UNKNOWN_EPISODE_ID_2}/watched`)
      .set(authed());

    expect(response.status).not.toBe(429);
  });

  it(
    'GET tracking routes are never throttled by the tracking-mutation budget (a burst of GET /tracking/library is never 429)',
    async () => {
      for (let i = 0; i < TRACKING_MUTATION_RATE_LIMIT_MAX + 5; i += 1) {
        const response = await request(httpServer()).get('/api/v1/tracking/library').set(authed());
        expect(response.status).not.toBe(429);
      }
    },
    60_000,
  );
});

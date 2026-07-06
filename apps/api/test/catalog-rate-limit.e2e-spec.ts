import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type { ProblemDetails } from '@bingelog/shared';
import { describe, expect, it, jest, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER (security audit — High — + review M2/M4)
// ============================================================================
// `GET /api/v1/catalog/search` throttling (30 req/60s/IP, named throttler
// `catalog-search`) is already implemented and GREEN — the tests for it
// below are unchanged from the existing behavior.
//
// What is still RED in this file, and what production must add:
//
// 1) A DEDICATED named throttler for the catalog "fiche" (detail) endpoints
//    — `GET /api/v1/catalog/shows/:tmdbId` and `GET /api/v1/catalog/movies/
//    :tmdbId` — which today carry NO throttling at all. This reverses a
//    previous design decision ("fiche reads are cache hits, no throttle
//    needed") that the security audit flagged High: even a cache-hit-heavy
//    endpoint has a cache-MISS path that calls TMDB directly (first sync /
//    stale refresh), and an unthrottled path to an upstream call is a DoS /
//    quota-exhaustion vector regardless of how rarely it's taken in the
//    common case.
//
//    Add to `apps/api/src/common/throttler/throttler.config.ts`'s shared
//    `THROTTLER_CONFIG` array a THIRD named throttler:
//
//      { name: 'catalog-detail', ttl: 60_000, limit: 60 }
//
//    Budget rationale (documented, not load-tested — same convention as the
//    `catalog-search` and auth thresholds): 60/60s/IP is deliberately more
//    generous than `catalog-search`'s 30/60s, because a well-behaved client
//    hitting `/shows/:tmdbId` or `/movies/:tmdbId` repeatedly (e.g. paging
//    through a season list, refreshing a details page) is overwhelmingly
//    likely to be served from cache — but the budget must stay non-zero and
//    finite specifically to bound the cache-MISS path (first sync of a new
//    tmdbId, or a stale-cache refresh) that does call TMDB, for the exact
//    same "don't let one client exhaust TMDB's shared quota for everyone
//    else" reason `catalog-search`'s budget exists.
//
//    Guard BOTH detail routes in `catalog.controller.ts` with:
//
//      @UseGuards(ThrottlerGuard)
//      @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
//      @SkipThrottle({ default: true, 'catalog-search': true })
//
//    on `getShow` (`GET shows/:tmdbId`) and `getMovie` (`GET movies/
//    :tmdbId`) — mirroring exactly how `search` already carries
//    `@Throttle({ 'catalog-search': ... })` + `@SkipThrottle({ default:
//    true })`. The `@SkipThrottle` is not optional: `ThrottlerGuard`
//    evaluates EVERY named throttler configured in `THROTTLER_CONFIG`
//    against EVERY guarded route unless that route explicitly skips it —
//    without it, `shows/:tmdbId` would also be silently capped by whatever
//    `default` (20/60s) and `catalog-search` (30/60s) allow, undermining the
//    dedicated 60/60s budget this file tests for.
//
//    The now-three-named-throttler `THROTTLER_CONFIG` also means the
//    EXISTING `search` route decorator must grow to skip the new name too:
//
//      @SkipThrottle({ default: true, 'catalog-detail': true })
//
//    (in addition to whatever it already skips) — otherwise `search` would
//    also be constrained by the new 60/60s `catalog-detail` budget on top of
//    its own 30/60s, which is harmless numerically today (30 < 60) but is
//    exactly the kind of silent, undocumented cross-budget coupling review
//    M4 flags below.
//
// 2) Symmetry / decoupling fix (review M4): `AccountController`'s `register`
//    and `login` are guarded with `@UseGuards(ThrottlerGuard)` but do not
//    skip the `catalog-search` (and, once added, `catalog-detail`) named
//    throttlers — meaning `ThrottlerGuard` evaluates those budgets against
//    `/auth/register` and `/auth/login` too, using a counter scoped to that
//    route's own handler (their `catalog-search`/`catalog-detail` counters
//    are entirely separate from `/catalog/search`'s and `/catalog/shows/
//    :tmdbId`'s own counters for those same throttler *names* — `@nestjs/
//    throttler`'s default key includes the controller class + handler name,
//    not just the throttler name — so flooding `/catalog/search` can never
//    directly exhaust `/auth/login`'s counter, even today). The actual bug
//    is more subtle and NOT reliably observable by flooding volume alone:
//    `/auth/login`/`/auth/register` are numerically safe today only because
//    their own `default` limits (20, 15) are stricter than the incidental
//    `catalog-search`/`catalog-detail` limits (30, 60) also silently applied
//    to them — so `default` always trips first and the coupling stays
//    invisible. The moment `default`'s limit is raised above 30 (or 60)
//    without also touching this incidental coupling, `/auth/*` would
//    silently start being capped by a budget that was never intended to
//    govern it. That is exactly the "fragile numeric coupling" this ticket
//    wants removed, structurally, rather than papered over with today's
//    numbers.
//
//    Fix: add to BOTH `register` and `login` in `account.controller.ts`:
//
//      @SkipThrottle({ 'catalog-search': true, 'catalog-detail': true })
//
//    so `/auth/*` is governed ONLY by `default`, full stop — no other named
//    throttler's limit can ever affect it again regardless of what number
//    it's configured with.
//
//    Because the coupling above is invisible to a black-box request-volume
//    test with the CURRENT numbers (see explanation above), this file
//    expresses the contract the way that IS reliably observable end to end:
//    exhausting `catalog-search`/`catalog-detail` must never push `/auth/*`
//    into 429 (the direction explicitly called out by the review), and
//    exhausting `/auth/*` must never push the catalog budgets into 429
//    either (the symmetric direction). Both are asserted below. The
//    decorator list above is the exact, authoritative fix if a future
//    developer wants to double-check the implementation directly instead of
//    only through this suite's black-box behavior.
// ============================================================================

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_SEARCH_RATE_LIMIT_MAX = 30;
const CATALOG_DETAIL_RATE_LIMIT_MAX = 60;
const REGISTER_RATE_LIMIT_MAX = 15;
const STRONG_PASSWORD = 'Correct-Horse-9!';

interface FakeShowDetails {
  show: {
    tmdbId: number;
    tvdbId: number | null;
    imdbId: string | null;
    title: string;
    originalTitle: string | null;
    overview: string | null;
    posterPath: string | null;
    firstAirDate: string | null;
  };
  seasons: [];
}

interface FakeMovieFiche {
  tmdbId: number;
  imdbId: string | null;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  releaseDate: string | null;
  runtimeMinutes: number | null;
}

function buildFakeShowDetails(tmdbId: number): FakeShowDetails {
  return {
    show: {
      tmdbId,
      tvdbId: null,
      imdbId: null,
      title: 'Rate Limit Probe Show',
      originalTitle: null,
      overview: null,
      posterPath: null,
      firstAirDate: null,
    },
    seasons: [],
  };
}

function buildFakeMovieFiche(tmdbId: number): FakeMovieFiche {
  return {
    tmdbId,
    imdbId: null,
    title: 'Rate Limit Probe Movie',
    originalTitle: null,
    overview: null,
    posterPath: null,
    releaseDate: null,
    runtimeMinutes: null,
  };
}

describe('catalog rate limiting (InitialPrompt.md §9/§10, security audit High, review M2/M4) — integration', () => {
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
    process.env['TMDB_API_KEY'] = 'test-tmdb-key-not-used-in-production';

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // A fast, always-successful fake so this suite never needs real network
    // I/O — the rate limiter itself is what's under test, not search/detail
    // result correctness (already covered by catalog-http.e2e-spec.ts). Every
    // tmdbId ever requested below resolves deterministically so every
    // non-throttled request is a clean 200, never a 500/404 that could be
    // mistaken for (or mask) a 429.
    const tmdbClient = {
      searchByTitle: jest.fn(() => Promise.resolve({ page: 1, totalPages: 0, totalResults: 0, results: [] })),
      getShowDetails: jest.fn((tmdbId: number) => Promise.resolve(buildFakeShowDetails(tmdbId))),
      getMovieDetails: jest.fn((tmdbId: number) => Promise.resolve(buildFakeMovieFiche(tmdbId))),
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
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
    await container.stop();
  });

  function httpServer(): Parameters<typeof request>[0] {
    return app.getHttpServer() as Parameters<typeof request>[0];
  }

  // --------------------------------------------------------------------------
  // NOTE ON TEST ORDERING (important — do not reorder carelessly):
  //
  // This suite boots a single Nest app for the whole file (one `beforeAll`),
  // so `@nestjs/throttler`'s in-memory storage persists across every `it`
  // block below, keyed per (controller+handler, IP, throttler name). Each
  // budget-exhausting test therefore leaves its own bucket exhausted for the
  // rest of the file (within the 60s ttl window, which comfortably covers
  // this suite's total real run time). Tests are ordered deliberately so
  // that:
  //   1. The FIRST test floods /auth/register (not /auth/login) to prove
  //      "auth flood doesn't affect catalog" — leaving /auth/login's own
  //      bucket untouched for a later test to use.
  //   2. The catalog-search / catalog-shows / catalog-movies budgets are
  //      then each exhausted in turn.
  //   3. The LAST test uses the still-fresh /auth/login bucket to prove
  //      "catalog floods don't affect auth" — the exact direction the
  //      security audit/review call out explicitly.
  // --------------------------------------------------------------------------

  it(
    `flooding /auth/register past its own budget (${REGISTER_RATE_LIMIT_MAX}/60s) does not throttle /catalog/search, /catalog/shows/:tmdbId or /catalog/movies/:tmdbId (symmetry — review M4)`,
    async () => {
      for (let attempt = 0; attempt < REGISTER_RATE_LIMIT_MAX; attempt += 1) {
        const response = await request(httpServer())
          .post('/api/v1/auth/register')
          .send({
            email: `rate-limit-symmetry-register-${attempt}@bingelog.test`,
            password: STRONG_PASSWORD,
            displayName: 'Rate Limit Symmetry Probe',
          });
        expect(response.status).not.toBe(429);
      }

      const throttledRegisterResponse = await request(httpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'rate-limit-symmetry-register-overflow@bingelog.test',
          password: STRONG_PASSWORD,
          displayName: 'Rate Limit Symmetry Probe',
        });
      expect(throttledRegisterResponse.status).toBe(429);

      // /auth/register's own budget is now exhausted. Each catalog route
      // below must still respond according to ITS OWN (untouched) budget —
      // none of them may have been silently affected by the /auth/register
      // flood above.
      //
      // NOTE: each of these 3 probe calls deliberately consumes exactly 1
      // request from that route's OWN catalog-search/catalog-detail bucket
      // (throttling is keyed per controller+handler+IP, independent of the
      // query string / :tmdbId value used) — the dedicated exhaustion tests
      // further down in this file account for that single already-consumed
      // unit by looping one fewer time before expecting their own 429.
      const searchResponse = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'symmetry-probe' });
      expect(searchResponse.status).not.toBe(429);

      const showResponse = await request(httpServer()).get('/api/v1/catalog/shows/1399');
      expect(showResponse.status).not.toBe(429);

      const movieResponse = await request(httpServer()).get('/api/v1/catalog/movies/438631');
      expect(movieResponse.status).not.toBe(429);
    },
    60_000,
  );

  it(
    `returns 429 (problem+json) once more than ${CATALOG_SEARCH_RATE_LIMIT_MAX} GET /catalog/search requests arrive from the same IP within 60s`,
    async () => {
      // -1: 1 request against this same bucket was already consumed by the
      // symmetry-probe test above (see its NOTE) — looping the full
      // CATALOG_SEARCH_RATE_LIMIT_MAX here would overshoot the budget by one
      // and trip the 429 a request early, inside this "must not be 429" loop.
      for (let attempt = 0; attempt < CATALOG_SEARCH_RATE_LIMIT_MAX - 1; attempt += 1) {
        const response = await request(httpServer())
          .get('/api/v1/catalog/search')
          .query({ query: 'rate-limit-probe' });
        expect(response.status).not.toBe(429);
      }

      const throttledResponse = await request(httpServer())
        .get('/api/v1/catalog/search')
        .query({ query: 'rate-limit-probe' });

      expect(throttledResponse.status).toBe(429);
      expect(throttledResponse.headers['content-type']).toContain('application/problem+json');
      const body = throttledResponse.body as ProblemDetails;
      expect(body.status).toBe(429);
    },
    60_000,
  );

  it('scopes the catalog rate limiter to /catalog/search only (a burst of health checks is never throttled)', async () => {
    for (let i = 0; i < CATALOG_SEARCH_RATE_LIMIT_MAX + 5; i += 1) {
      const response = await request(httpServer()).get('/api/v1/health');
      expect(response.status).not.toBe(429);
    }
  });

  // ==========================================================================
  // TARGET DECISION (security audit High, review M2) — replaces the previous
  // "GET /catalog/shows/:tmdbId and /catalog/movies/:tmdbId are NOT rate
  // limited" decision. A dedicated `catalog-detail` throttler now protects
  // these routes: 60 req/60s/IP — more generous than `catalog-search`'s
  // 30/60s (these are cache hits most of the time) but explicitly non-zero,
  // to bound the cache-MISS path that still calls TMDB directly. See this
  // file's header note for the exact production decorators expected.
  // ==========================================================================

  it(
    `returns 429 (problem+json) once more than ${CATALOG_DETAIL_RATE_LIMIT_MAX} GET /catalog/shows/:tmdbId requests arrive from the same IP within 60s (dedicated catalog-detail budget, security audit High)`,
    async () => {
      // -1: same accounting as the /catalog/search test above — the
      // symmetry-probe test already consumed 1 request from this bucket.
      for (let attempt = 0; attempt < CATALOG_DETAIL_RATE_LIMIT_MAX - 1; attempt += 1) {
        const response = await request(httpServer()).get('/api/v1/catalog/shows/1399');
        expect(response.status).not.toBe(429);
      }

      const throttledResponse = await request(httpServer()).get('/api/v1/catalog/shows/1399');

      expect(throttledResponse.status).toBe(429);
      expect(throttledResponse.headers['content-type']).toContain('application/problem+json');
      const body = throttledResponse.body as ProblemDetails;
      expect(body.status).toBe(429);
    },
    60_000,
  );

  it(
    `returns 429 (problem+json) once more than ${CATALOG_DETAIL_RATE_LIMIT_MAX} GET /catalog/movies/:tmdbId requests arrive from the same IP within 60s (dedicated catalog-detail budget, security audit High)`,
    async () => {
      // -1: same accounting as the /catalog/search test above — the
      // symmetry-probe test already consumed 1 request from this bucket.
      for (let attempt = 0; attempt < CATALOG_DETAIL_RATE_LIMIT_MAX - 1; attempt += 1) {
        const response = await request(httpServer()).get('/api/v1/catalog/movies/438631');
        expect(response.status).not.toBe(429);
      }

      const throttledResponse = await request(httpServer()).get('/api/v1/catalog/movies/438631');

      expect(throttledResponse.status).toBe(429);
      expect(throttledResponse.headers['content-type']).toContain('application/problem+json');
      const body = throttledResponse.body as ProblemDetails;
      expect(body.status).toBe(429);
    },
    60_000,
  );

  it(
    'exhausting the catalog-search AND catalog-detail (shows/movies) budgets does not throttle /auth/login (non-regression — independent named throttlers, security audit High / review M4)',
    async () => {
      // By this point in the file, /catalog/search, /catalog/shows/:tmdbId
      // and /catalog/movies/:tmdbId have each already been driven past their
      // own budget above and are currently returning 429. /auth/login's own
      // bucket, however, has never been touched in this file (the earlier
      // symmetry test deliberately used /auth/register instead) — so a
      // single login request below must still be answered on its own merits,
      // never inheriting a 429 from any of the catalog floods above.
      const loginResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'rate-limit-non-regression-probe@bingelog.test', password: 'irrelevant-9!' });

      expect(loginResponse.status).not.toBe(429);
    },
    60_000,
  );
});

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
// NOTE FOR THE GREEN-PHASE DEVELOPER (InitialPrompt.md §9/§10 — rate limiting)
// ============================================================================
// `GET /api/v1/catalog/search` does not exist yet (see
// catalog-http.e2e-spec.ts's header note) — every request below currently
// 404s, so every test in this file is RED: the loops below never see a 429
// because they never see anything but 404, and the final "must now be
// throttled" assertion fails.
//
// This mirrors apps/api/test/auth-rate-limit.e2e-spec.ts's existing pattern
// (`@nestjs/throttler`'s `ThrottlerModule` + a named throttler guard scoped
// to a specific controller/route) applied to `/catalog/search`:
//
//   GET /api/v1/catalog/search -> max 30 requests / 60s per IP
//
// Rationale for the threshold (documented, not load-tested): `/catalog/
// search` is a thin proxy in front of TMDB's own rate limits — TMDB itself
// throttles this API's shared key, so an overly generous per-client budget
// here just lets one client exhaust that shared quota for every other user.
// 30/60s/IP is deliberately tighter than the existing login threshold
// (20/60s, but login has its own separate brute-force lockout on top) and
// register (15/60s) thresholds, while still comfortably above normal
// interactive typing/pagination usage (a user paging through search results
// one page at a time, or debouncing keystrokes client-side, will never come
// close to 30 requests in a minute). Once more is known about actual usage
// and TMDB's real quota, revisit this number — it is not derived from a load
// test, only from the same reasoning `auth-rate-limit.e2e-spec.ts` documents
// for its own thresholds.
//
// Implementation notes:
//   - `CatalogModule` has no `ThrottlerModule` registration today (only
//     `AccountModule` does, at `{ name: 'default', ttl: 60_000, limit: 20 }}`
//     — see account.module.ts). Adding a second, differently-named throttler
//     config (e.g. `{ name: 'catalog-search', ttl: 60_000, limit: 30 }`) is
//     required; `@nestjs/throttler` supports multiple named throttlers
//     registered across different modules within one app.
//   - Guard the search route with `@UseGuards(ThrottlerGuard)` +
//     `@Throttle({ 'catalog-search': { limit: 30, ttl: 60_000 } })`,
//     mirroring `@Throttle({ default: { limit: 15, ttl: 60_000 } })` on
//     `AccountController.register` (account.controller.ts).
//   - The exceeded-limit response must be a normal 429 problem+json — the
//     app-wide `ProblemDetailsFilter` already turns Nest's built-in
//     `ThrottlerException` into that shape (see
//     auth-rate-limit.e2e-spec.ts's identical note), no extra filter needed.
//   - `/catalog/shows/:tmdbId` and `/catalog/movies/:tmdbId` are NOT part of
//     this budget (scoping test below) — only `/catalog/search` proxies a
//     TMDB *search*; the fiche endpoints are cache reads after the first
//     sync and do not need the same protection.
// ============================================================================

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_SEARCH_RATE_LIMIT_MAX = 30;

describe('catalog search rate limiting (InitialPrompt.md §9/§10) — integration', () => {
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

    // A fast, always-empty fake so this suite never needs real network I/O —
    // the rate limiter itself is what's under test, not search result
    // correctness (already covered by catalog-http.e2e-spec.ts and
    // search-catalog.use-case.spec.ts).
    const tmdbClient = {
      searchByTitle: jest.fn(() => Promise.resolve({ page: 1, totalPages: 0, totalResults: 0, results: [] })),
      getMovieDetails: jest.fn(),
      getShowDetails: jest.fn(),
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

  it(
    `returns 429 (problem+json) once more than ${CATALOG_SEARCH_RATE_LIMIT_MAX} GET /catalog/search requests arrive from the same IP within 60s`,
    async () => {
      for (let attempt = 0; attempt < CATALOG_SEARCH_RATE_LIMIT_MAX; attempt += 1) {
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

  it('does not apply the /catalog/search budget to /catalog/shows/:tmdbId', async () => {
    for (let i = 0; i < CATALOG_SEARCH_RATE_LIMIT_MAX + 5; i += 1) {
      const response = await request(httpServer()).get('/api/v1/catalog/shows/1399');
      expect(response.status).not.toBe(429);
    }
  });
});

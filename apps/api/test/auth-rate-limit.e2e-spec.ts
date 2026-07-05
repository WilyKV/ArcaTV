import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type { ProblemDetails } from '@bingelog/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

// NOTE FOR THE GREEN-PHASE DEVELOPER (InitialPrompt.md §10 — rate limiting):
// There is currently NO rate limiter anywhere in apps/api (no
// `@nestjs/throttler` dependency, no `@Throttle` decorator). This spec
// documents the exact, strict, auth-dedicated thresholds that must be
// implemented — e.g. via `@nestjs/throttler`'s `ThrottlerModule` + a named
// throttler guard/decorator scoped to `AccountController`, distinct from any
// future API-wide default throttle:
//
//   POST /api/v1/auth/login    -> max 20 requests / 60s per IP
//   POST /api/v1/auth/register -> max 15 requests / 60s per IP
//
// Once the threshold is exceeded within the window, the NEXT request must get
// HTTP 429 (Too Many Requests) as a normalized RFC 7807 problem+json body
// (the app-wide `ProblemDetailsFilter` already turns any `HttpException` —
// including Nest's built-in `ThrottlerException` — into that shape, so no
// extra filter wiring should be required).
//
// These numbers are deliberately set ABOVE the cumulative number of
// login/register calls the existing `account.integration-spec.ts` suite
// makes against its own single app instance (13 logins, 11 registers at the
// time this test was written) so that hardening this endpoint does not turn
// those already-passing tests red. Do not lower these thresholds without
// re-checking that file's call counts.
import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const STRONG_PASSWORD = 'Correct-Horse-9!';
const LOGIN_RATE_LIMIT_MAX = 20;
const REGISTER_RATE_LIMIT_MAX = 15;

describe('auth rate limiting (InitialPrompt.md §10) — integration', () => {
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
    process.env['JWT_REFRESH_SECRET'] = 'test-refresh-secret-not-used-in-production';

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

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
    `returns 429 (problem+json) once more than ${LOGIN_RATE_LIMIT_MAX} POST /auth/login requests arrive from the same IP within 60s`,
    async () => {
      // An unknown email keeps every attempt on the "no such account" branch,
      // so this exercises the rate limiter in isolation from the per-account
      // brute-force lockout (InitialPrompt.md §10's *other* control, already
      // covered by account.integration-spec.ts).
      const probeCredentials = {
        email: 'rate-limit-login-probe@bingelog.test',
        password: 'irrelevant-9!',
      };

      for (let attempt = 0; attempt < LOGIN_RATE_LIMIT_MAX; attempt += 1) {
        const response = await request(httpServer())
          .post('/api/v1/auth/login')
          .send(probeCredentials);
        expect(response.status).not.toBe(429);
      }

      const throttledResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send(probeCredentials);

      expect(throttledResponse.status).toBe(429);
      expect(throttledResponse.headers['content-type']).toContain('application/problem+json');
      const body = throttledResponse.body as ProblemDetails;
      expect(body.status).toBe(429);
    },
    60_000,
  );

  it(
    `returns 429 (problem+json) once more than ${REGISTER_RATE_LIMIT_MAX} POST /auth/register requests arrive from the same IP within 60s`,
    async () => {
      for (let attempt = 0; attempt < REGISTER_RATE_LIMIT_MAX; attempt += 1) {
        const response = await request(httpServer())
          .post('/api/v1/auth/register')
          .send({
            email: `rate-limit-register-${attempt}@bingelog.test`,
            password: STRONG_PASSWORD,
            displayName: 'Rate Limit Probe',
          });
        expect(response.status).not.toBe(429);
      }

      const throttledResponse = await request(httpServer())
        .post('/api/v1/auth/register')
        .send({
          email: 'rate-limit-register-overflow@bingelog.test',
          password: STRONG_PASSWORD,
          displayName: 'Rate Limit Probe',
        });

      expect(throttledResponse.status).toBe(429);
      expect(throttledResponse.headers['content-type']).toContain('application/problem+json');
      const body = throttledResponse.body as ProblemDetails;
      expect(body.status).toBe(429);
    },
    60_000,
  );

  it('scopes the auth rate limiter to /auth/* only (a burst of health checks is never throttled)', async () => {
    for (let i = 0; i < LOGIN_RATE_LIMIT_MAX + 5; i += 1) {
      const response = await request(httpServer()).get('/api/v1/health');
      expect(response.status).not.toBe(429);
    }
  });
});

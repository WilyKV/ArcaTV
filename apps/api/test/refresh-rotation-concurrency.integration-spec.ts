import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

// NOTE FOR THE GREEN-PHASE DEVELOPER (InitialPrompt.md §10 — atomic refresh
// rotation): today `RefreshUseCase.rotate()` (apps/api/src/account/
// application/use-cases/refresh.use-case.ts) performs the rotation as TWO
// independent, separately-awaited repository calls:
//
//   await refreshTokenRepository.create({...})               // insert child
//   await refreshTokenRepository.revoke(current.id, {...})   // revoke parent
//
// Nothing ties those two calls together in a single DB transaction, and
// nothing takes a row lock on the stale token while deciding whether to
// rotate it. That leaves a real window: two /auth/refresh requests
// presenting the SAME valid refresh token can both read it via
// `findByTokenHash` as "not yet revoked" before either one writes, and both
// then proceed to rotate it — minting TWO live children in the same family
// instead of exactly one succeeding and the other being rejected.
//
// The corresponding unit-level contract (refresh.use-case.spec.ts) now
// requires a single atomic `refreshTokenRepository.rotate({ staleTokenId,
// userId, familyId, tokenHash, expiresAt })` repository call — implemented
// against Postgres as one `$transaction` (e.g. an `UPDATE ... WHERE id = ?
// AND revokedAt IS NULL` guarding the stale row, combined with the `INSERT`
// of the new row, so a losing concurrent transaction observes 0 affected
// rows and must fail instead of silently also succeeding).
//
// This integration test exercises the REAL race against a real Postgres
// instance. It is expected to be flaky-to-failing today (both concurrent
// requests may well succeed) and must become reliably green once rotation is
// made atomic.
import { AccountModule } from '../src/account/interface/account.module.js';
import { validateEnv } from '../src/common/config/env.schema.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';

function extractCookie(response: request.Response, cookieName: string): string | undefined {
  const rawCookies = response.headers['set-cookie'] as unknown as string[] | undefined;
  return rawCookies?.find((cookie) => cookie.startsWith(`${cookieName}=`));
}

describe('refresh-token rotation atomicity under concurrency (InitialPrompt.md §10) — integration', () => {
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
      imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }), AccountModule],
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
    'allows only ONE of two concurrent /auth/refresh requests presenting the same valid token to succeed',
    async () => {
      const email = 'concurrent-refresh@bingelog.test';

      await request(httpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: STRONG_PASSWORD, displayName: 'Concurrency User' })
        .expect(201);

      const loginResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD })
        .expect(200);
      const refreshCookie = extractCookie(loginResponse, 'refresh_token');
      expect(refreshCookie).toBeDefined();

      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      const [originalTokenRow] = await prisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(originalTokenRow).toBeDefined();
      const familyId = originalTokenRow?.familyId ?? '';

      // Fire both requests "at the same time": both are issued before either
      // has a chance to await its own response, so their handlers' async
      // work can interleave inside the same running app/DB — exactly the
      // condition a non-atomic rotate() is exposed to. Both present the
      // identical, still-valid refresh cookie.
      const [firstResponse, secondResponse] = await Promise.all([
        request(httpServer()).post('/api/v1/auth/refresh').set('Cookie', refreshCookie ?? ''),
        request(httpServer()).post('/api/v1/auth/refresh').set('Cookie', refreshCookie ?? ''),
      ]);

      // Exactly one of the two concurrent requests may rotate the token;
      // the other must be rejected (reuse-detected or invalid), never both
      // succeeding with 200.
      const statuses = [firstResponse.status, secondResponse.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 401]);

      // The original (parent) token must end up revoked exactly once, and
      // exactly one live child token must exist in the family — never two,
      // which would mean both concurrent requests minted a valid rotation.
      const childRowsInFamily = await prisma.refreshToken.findMany({ where: { familyId } });
      const activeChildren = childRowsInFamily.filter(
        (row) => row.revokedAt === null && row.id !== originalTokenRow?.id,
      );
      expect(activeChildren).toHaveLength(1);

      const staleParent = await prisma.refreshToken.findUniqueOrThrow({
        where: { id: originalTokenRow?.id ?? '' },
      });
      expect(staleParent.revokedAt).not.toBeNull();
    },
    60_000,
  );
});

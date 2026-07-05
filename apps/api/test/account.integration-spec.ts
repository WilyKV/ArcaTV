import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AccessTokenResponse, ProblemDetails, RegisterResponse } from '@bingelog/shared';
import { describe, expect, it, jest, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

// NOTE FOR THE GREEN-PHASE DEVELOPER:
// - `AccountModule` does not exist yet: it must be created under
//   apps/api/src/account/interface/account.module.ts (domain/application/
//   infrastructure/interface layering per InitialPrompt.md §7), exposing
//   POST /api/v1/auth/{register,login,refresh,logout}.
// - The current Prisma schema (apps/api/prisma/schema.prisma) has no
//   brute-force lockout bookkeeping on `User` (no failedAttempts/lockedUntil
//   or equivalent columns) — a migration is required before the lockout
//   assertions below can pass.
// - `argon2` and a JWT library are not yet dependencies of apps/api.
import { AccountModule } from '../src/account/interface/account.module.js';
import { validateEnv } from '../src/common/config/env.schema.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const STRONG_PASSWORD = 'Correct-Horse-9!';
const MAX_FAILED_ATTEMPTS = 5;

function extractCookie(response: request.Response, cookieName: string): string | undefined {
  const rawCookies = response.headers['set-cookie'] as unknown as string[] | undefined;
  return rawCookies?.find((cookie) => cookie.startsWith(`${cookieName}=`));
}

function cookieValue(rawCookie: string): string {
  const [pair] = rawCookie.split(';');
  const [, value] = (pair ?? '').split('=');
  return value ?? '';
}

/**
 * Full register → login → refresh (rotation) → reuse-detected → logout
 * lifecycle against a real Postgres (testcontainers), per InitialPrompt.md
 * §6/§10. Mirrors the existing testcontainers pattern from
 * apps/api/test/prisma-constraints.integration-spec.ts (own disposable
 * container, `prisma migrate deploy` against it, no shared fixture).
 */
describe('account (register/login/refresh/logout) — integration', () => {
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

  async function registerUser(email: string, displayName = 'Jane Doe') {
    return request(httpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: STRONG_PASSWORD, displayName });
  }

  describe('POST /auth/register', () => {
    it('creates an account and never returns the password or its hash', async () => {
      const response = await registerUser('register-happy-path@bingelog.test');

      expect(response.status).toBe(201);
      const body = response.body as RegisterResponse;
      expect(body).toMatchObject({
        email: 'register-happy-path@bingelog.test',
        displayName: 'Jane Doe',
      });
      expect(body).not.toHaveProperty('password');
      expect(body).not.toHaveProperty('passwordHash');

      const stored = await prisma.user.findUniqueOrThrow({
        where: { email: 'register-happy-path@bingelog.test' },
      });
      expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
      expect(stored.passwordHash).not.toBe(STRONG_PASSWORD);
    });

    it('rejects a duplicate email with a normalized 409 problem+json', async () => {
      await registerUser('duplicate@bingelog.test');

      const response = await registerUser('duplicate@bingelog.test');

      expect(response.status).toBe(409);
      expect(response.headers['content-type']).toContain('application/problem+json');
      const body = response.body as ProblemDetails;
      expect(body.code).toBe('EMAIL_ALREADY_EXISTS');
      expect(JSON.stringify(body)).not.toContain(STRONG_PASSWORD);
    });

    it('rejects a weak password with a 400 validation error', async () => {
      const response = await request(httpServer())
        .post('/api/v1/auth/register')
        .send({ email: 'weak-password@bingelog.test', password: 'weak', displayName: 'Jane Doe' });

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/problem+json');
    });

    it('rejects an invalid email with a 400 validation error', async () => {
      const response = await request(httpServer())
        .post('/api/v1/auth/register')
        .send({ email: 'not-an-email', password: STRONG_PASSWORD, displayName: 'Jane Doe' });

      expect(response.status).toBe(400);
    });
  });

  describe('POST /auth/login', () => {
    it('issues an access token and a Set-Cookie refresh token for valid credentials', async () => {
      await registerUser('login-happy-path@bingelog.test');

      const response = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'login-happy-path@bingelog.test', password: STRONG_PASSWORD });

      expect(response.status).toBe(200);
      const body = response.body as AccessTokenResponse;
      expect(body).toMatchObject({ tokenType: 'Bearer' });
      expect(typeof body.accessToken).toBe('string');
      expect(body.expiresIn).toBeGreaterThan(0);
      expect(body).not.toHaveProperty('refreshToken');

      const refreshCookie = extractCookie(response, 'refresh_token');
      expect(refreshCookie).toBeDefined();
      expect(refreshCookie).toMatch(/HttpOnly/i);
      expect(refreshCookie).toMatch(/Secure/i);
      expect(refreshCookie).toMatch(/SameSite=(Strict|Lax)/i);
    });

    it('stores only a hash of the refresh token, never the cookie value itself', async () => {
      await registerUser('login-hash-check@bingelog.test');

      const response = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'login-hash-check@bingelog.test', password: STRONG_PASSWORD });

      const refreshCookie = extractCookie(response, 'refresh_token');
      const rawToken = cookieValue(refreshCookie ?? '');

      const user = await prisma.user.findUniqueOrThrow({
        where: { email: 'login-hash-check@bingelog.test' },
      });
      const storedTokens = await prisma.refreshToken.findMany({ where: { userId: user.id } });

      expect(storedTokens).toHaveLength(1);
      expect(storedTokens[0]?.tokenHash).not.toBe(rawToken);
    });

    it('rejects a wrong password and an unknown email with the exact same generic 401', async () => {
      await registerUser('login-wrong-password@bingelog.test');

      const wrongPassword = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'login-wrong-password@bingelog.test', password: 'totally-wrong-9!' });
      const unknownEmail = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'no-such-account@bingelog.test', password: 'totally-wrong-9!' });

      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      const wrongPasswordBody = wrongPassword.body as ProblemDetails;
      const unknownEmailBody = unknownEmail.body as ProblemDetails;
      expect(wrongPasswordBody.code).toBe('INVALID_CREDENTIALS');
      expect(wrongPasswordBody.detail).toBe(unknownEmailBody.detail);
    });
  });

  describe('brute-force lockout (InitialPrompt.md §10)', () => {
    it(
      `locks the account after ${MAX_FAILED_ATTEMPTS} failed attempts, rejecting even the correct password`,
      async () => {
        const email = 'lockout-target@bingelog.test';
        await registerUser(email);

        for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
          const failedAttempt = await request(httpServer())
            .post('/api/v1/auth/login')
            .send({ email, password: 'wrong-password-9!' });
          expect(failedAttempt.status).toBe(401);
        }

        const responseWithCorrectPassword = await request(httpServer())
          .post('/api/v1/auth/login')
          .send({ email, password: STRONG_PASSWORD });

        expect(responseWithCorrectPassword.status).toBe(423);
        const body = responseWithCorrectPassword.body as ProblemDetails;
        expect(body.code).toBe('ACCOUNT_LOCKED');
      },
      30_000,
    );
  });

  describe('full lifecycle: register → login → refresh (rotation) → reuse-detected → logout', () => {
    it(
      'rotates the refresh token, detects replay of the rotated-away token, revokes the whole family, and honors logout',
      async () => {
        // NOTE: this scenario deliberately does NOT use `request.agent(...)`.
        // The `refresh_token` cookie carries the `Secure` attribute (asserted
        // below and in the login test) — as required, it must never be sent
        // back over a non-TLS connection. supertest serves the Nest app over
        // plain `http:`, and its underlying cookie jar (`cookiejar`) correctly
        // implements RFC 6265 by refusing to resend a `Secure` cookie on such
        // a connection. An automatic-jar `agent` would therefore silently
        // drop `refresh_token` on every subsequent request, which is not a
        // test bug to work around by weakening the `Secure` attribute — it is
        // exactly the tool's cookie jar being incompatible with a genuinely
        // secure cookie under plain HTTP. Instead we extract `refresh_token`
        // from each response's `Set-Cookie` header ourselves and forward it
        // explicitly with `.set('Cookie', ...)`, mirroring the pattern already
        // used below (reuse-detection step) and in the "expired refresh
        // token" and "no secrets in logs" scenarios in this same file.
        const email = 'lifecycle@bingelog.test';

        await request(httpServer())
          .post('/api/v1/auth/register')
          .send({ email, password: STRONG_PASSWORD, displayName: 'Lifecycle User' })
          .expect(201);

        const loginResponse = await request(httpServer())
          .post('/api/v1/auth/login')
          .send({ email, password: STRONG_PASSWORD })
          .expect(200);
        const originalRefreshCookie = extractCookie(loginResponse, 'refresh_token');
        expect(originalRefreshCookie).toBeDefined();
        expect(originalRefreshCookie).toMatch(/Secure/i);

        const user = await prisma.user.findUniqueOrThrow({ where: { email } });
        const [originalTokenRow] = await prisma.refreshToken.findMany({
          where: { userId: user.id },
        });
        expect(originalTokenRow).toBeDefined();
        const familyId = originalTokenRow?.familyId;

        // --- rotation ---
        const refreshResponse = await request(httpServer())
          .post('/api/v1/auth/refresh')
          .set('Cookie', originalRefreshCookie ?? '')
          .expect(200);
        const rotatedRefreshCookie = extractCookie(refreshResponse, 'refresh_token');
        expect(rotatedRefreshCookie).toBeDefined();
        expect(rotatedRefreshCookie).toMatch(/Secure/i);
        expect(cookieValue(rotatedRefreshCookie ?? '')).not.toBe(
          cookieValue(originalRefreshCookie ?? ''),
        );

        const rotatedOriginal = await prisma.refreshToken.findUniqueOrThrow({
          where: { id: originalTokenRow?.id ?? '' },
        });
        expect(rotatedOriginal.revokedAt).not.toBeNull();
        expect(rotatedOriginal.replacedByTokenId).not.toBeNull();
        expect(rotatedOriginal.familyId).toBe(familyId);

        const currentTokenRow = await prisma.refreshToken.findUniqueOrThrow({
          where: { id: rotatedOriginal.replacedByTokenId ?? '' },
        });
        expect(currentTokenRow.familyId).toBe(familyId);
        expect(currentTokenRow.revokedAt).toBeNull();

        // --- reuse detection: replay the ORIGINAL (already-rotated) cookie ---
        const replayResponse = await request(httpServer())
          .post('/api/v1/auth/refresh')
          .set('Cookie', originalRefreshCookie ?? '');

        expect(replayResponse.status).toBe(401);
        const replayBody = replayResponse.body as ProblemDetails;
        expect(replayBody.code).toBe('REFRESH_TOKEN_REUSED');

        // The whole family — including the token that WAS still valid — must
        // now be revoked as a result of the detected replay.
        const currentAfterReplay = await prisma.refreshToken.findUniqueOrThrow({
          where: { id: currentTokenRow.id },
        });
        expect(currentAfterReplay.revokedAt).not.toBeNull();

        // The rotated (post-refresh) cookie was, until the replay above, the
        // one still-valid credential in the family. It must now be rejected
        // too, since reuse detection burns the entire family.
        const attemptWithFormerlyValidCookie = await request(httpServer())
          .post('/api/v1/auth/refresh')
          .set('Cookie', rotatedRefreshCookie ?? '');
        expect(attemptWithFormerlyValidCookie.status).toBe(401);

        // --- logout ---
        // The family is burned by the reuse detection above; re-authenticate
        // to get a fresh session to exercise logout against.
        const reloginResponse = await request(httpServer())
          .post('/api/v1/auth/login')
          .send({ email, password: STRONG_PASSWORD })
          .expect(200);
        const sessionCookieForLogout = extractCookie(reloginResponse, 'refresh_token');
        expect(sessionCookieForLogout).toBeDefined();

        const logoutResponse = await request(httpServer())
          .post('/api/v1/auth/logout')
          .set('Cookie', sessionCookieForLogout ?? '');
        expect([200, 204]).toContain(logoutResponse.status);

        const clearedCookie = extractCookie(logoutResponse, 'refresh_token');
        if (clearedCookie !== undefined) {
          expect(clearedCookie).toMatch(/(Max-Age=0|Expires=Thu, 01 Jan 1970)/i);
        }

        const tokensAfterLogout = await prisma.refreshToken.findMany({
          where: { userId: user.id },
          orderBy: { issuedAt: 'desc' },
        });
        expect(tokensAfterLogout[0]?.revokedAt).not.toBeNull();
      },
      60_000,
    );

    it(
      'rejects an expired refresh token with a 401 REFRESH_TOKEN_INVALID',
      async () => {
        const email = 'expired-refresh@bingelog.test';
        const agent = request.agent(httpServer());

        await agent
          .post('/api/v1/auth/register')
          .send({ email, password: STRONG_PASSWORD, displayName: 'Expired Token User' })
          .expect(201);
        const loginResponse = await agent
          .post('/api/v1/auth/login')
          .send({ email, password: STRONG_PASSWORD })
          .expect(200);
        const refreshCookie = extractCookie(loginResponse, 'refresh_token');

        const user = await prisma.user.findUniqueOrThrow({ where: { email } });
        await prisma.refreshToken.updateMany({
          where: { userId: user.id },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });

        const response = await request(httpServer())
          .post('/api/v1/auth/refresh')
          .set('Cookie', refreshCookie ?? '');

        expect(response.status).toBe(401);
        const body = response.body as ProblemDetails;
        expect(body.code).toBe('REFRESH_TOKEN_INVALID');
      },
      30_000,
    );
  });

  describe('transverse security (InitialPrompt.md §10)', () => {
    it('never writes the plaintext password or the raw refresh token to stdout logs', async () => {
      const email = 'no-secrets-in-logs@bingelog.test';
      const writeSpy = jest.spyOn(process.stdout, 'write');

      await request(httpServer())
        .post('/api/v1/auth/register')
        .send({ email, password: STRONG_PASSWORD, displayName: 'Log Check User' });
      const loginResponse = await request(httpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: STRONG_PASSWORD });
      const refreshCookie = extractCookie(loginResponse, 'refresh_token');
      const rawRefreshToken = cookieValue(refreshCookie ?? '');

      const loggedChunks = writeSpy.mock.calls.map((call) => String(call[0]));
      writeSpy.mockRestore();

      const loggedOutput = loggedChunks.join('\n');
      expect(loggedOutput).not.toContain(STRONG_PASSWORD);
      if (rawRefreshToken.length > 0) {
        expect(loggedOutput).not.toContain(rawRefreshToken);
      }
    });
  });
});

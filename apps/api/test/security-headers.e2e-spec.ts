import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
// NOTE FOR THE GREEN-PHASE DEVELOPER (InitialPrompt.md §10 — security headers):
// `configureSecurityHeaders` does not exist yet. The security middleware
// (currently an inline `app.use(helmet({...}))` call in `src/main.ts`, lines
// ~18-35: CSP, `referrerPolicy: 'no-referrer'`, `crossOriginResourcePolicy:
// 'same-site'`) must be extracted into this exported, reusable function so
// that BOTH the real bootstrap (main.ts) and this test apply the *exact same*
// middleware chain — no risk of the test silently drifting from production
// by hand-copying the config twice. Extend it to also set a restrictive
// `Permissions-Policy` header: helmet v7 does not ship one out of the box
// (the old `feature-policy`/`permissions-policy` plugin was dropped), so this
// will need a small additional middleware, e.g.:
//
//   res.setHeader(
//     'Permissions-Policy',
//     'geolocation=(), camera=(), microphone=(), payment=()',
//   );
//
// Suggested location: apps/api/src/common/security/security-headers.ts,
// exporting `configureSecurityHeaders(app: INestApplication): void`.
import { configureSecurityHeaders } from '../src/common/security/security-headers.js';

describe('Security headers (e2e, InitialPrompt.md §10)', () => {
  let app: INestApplication;
  let httpServer: Parameters<typeof request>[0];

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    // `configureSecurityHeaders` does not exist yet (see the import note
    // above) so it currently type-checks as `any`, which trips
    // `no-unsafe-call`. This directive — like the rest of this RED-phase
    // test — should stop being necessary, and should be removed, once the
    // Green-phase developer adds a properly-typed export.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    configureSecurityHeaders(app);
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    await app.close();
  });

  it('sets a Content-Security-Policy that restricts default-src to self (already-in-place sanity check)', async () => {
    const response = await request(httpServer).get('/api/v1/health');

    expect(response.headers['content-security-policy']).toBeDefined();
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('sets X-Content-Type-Options: nosniff (already-in-place sanity check)', async () => {
    const response = await request(httpServer).get('/api/v1/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sets a restrictive Referrer-Policy (already-in-place sanity check)', async () => {
    const response = await request(httpServer).get('/api/v1/health');

    expect(response.headers['referrer-policy']).toBe('no-referrer');
  });

  it('sets a restrictive Permissions-Policy disabling geolocation, camera, microphone and payment', async () => {
    const response = await request(httpServer).get('/api/v1/health');

    expect(response.headers['permissions-policy']).toBeDefined();
    const policy = response.headers['permissions-policy'] ?? '';
    expect(policy).toContain('geolocation=()');
    expect(policy).toContain('camera=()');
    expect(policy).toContain('microphone=()');
    expect(policy).toContain('payment=()');
  });

  it('applies the same restrictive headers on auth routes too, not just /health', async () => {
    const response = await request(httpServer)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@bingelog.test', password: 'whatever-9!' });

    expect(response.headers['permissions-policy']).toBeDefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});

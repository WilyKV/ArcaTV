import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import { importJobResponseSchema, type AccessTokenResponse, type ImportJobResponse } from '@bingelog/shared';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { MAX_IMPORT_FILE_SIZE_BYTES } from '../src/import/interface/import-limits.constants.js';
import { buildZipBuffer } from './fixtures/import/build-test-zip.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * This whole file is RED until `ImportModule` (controller, use-cases,
 * `ZipArchiveReader`, `PrismaImportRepository` wiring) exists and is mounted
 * in `AppModule`, NOT marked `@Public()` — mirrors tracking-http.e2e-spec.ts
 * exactly, but this is Module M1's FIRST full HTTP round-trip, so it also
 * covers multipart upload (`supertest`'s `.attach(...)`, a first for this
 * repo — no other e2e-spec exercises file upload) and its own dedicated
 * error statuses (400/415/413) alongside the already-established 401/404
 * auth/isolation matrix.
 *
 * ENDPOINT × CASE × HTTP CODE MATRIX asserted by this file:
 *
 *   POST /api/v1/import       -> 202 (accepted) / 400 (no file) / 415 (not a .zip) / 413 (too large) / 422 (corrupted/unreadable .zip) / 401 (no token)
 *   GET  /api/v1/import/:id   -> 200 / 400 (malformed id, not a UUID) / 404 (unknown or another user's job) / 401 (no token)
 *   GET  /api/v1/import       -> 200 (only the caller's own jobs) / 401 (no token)
 *
 * ADDENDUM (T-b2 NO-GO hardening): the 422 case below requires
 * `ImportArchiveUnreadableError` (apps/api/src/import/domain/errors.ts) to be
 * thrown by `ZipArchiveReader` and mapped by `ImportErrorFilter` — see
 * apps/api/src/import/infrastructure/zip-archive.reader.spec.ts and
 * apps/api/src/import/interface/import-error.filter.spec.ts for the unit-level
 * Red-phase specs this end-to-end case complements. The whole point of this
 * one is proving the failure surfaces as a clean 4xx problem+json response
 * through the REAL HTTP stack (multer -> controller -> use-case -> real
 * `ZipArchiveReader` -> filter), not a 500 leaking an unhandled exception.
 *
 * Synthetic zip fixtures are built in-memory by
 * apps/api/test/fixtures/import/build-test-zip.ts — never real TV Time data.
 *
 * `MAX_IMPORT_FILE_SIZE_BYTES` (apps/api/src/import/interface/import-limits.constants.ts)
 * is a new contract this suite requires: keep it small enough (e.g. a few
 * tens of MiB) that allocating `MAX_IMPORT_FILE_SIZE_BYTES + 1` bytes in the
 * "too large" test stays fast — TV Time GDPR exports are, in practice, a few
 * MB of CSV.
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';

function buildSampleExportZip(): Buffer {
  return buildZipBuffer([
    {
      name: 'tracking-prod-records-v2.csv',
      content: [
        'key,show_id,episode_id',
        'watch-episode-1,100,200',
        'watch-episode-2,100,201',
        'watch-episode-3,101,300',
      ].join('\n') + '\n',
    },
  ]);
}

describe('import HTTP endpoints (e2e)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;
  let accessTokenA: string;
  let accessTokenB: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('bingelog_test')
      .withUsername('bingelog')
      .withPassword('bingelog')
      .start();

    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = 'test-access-secret-not-used-in-production';
    process.env['TMDB_API_KEY'] = 'import-http-suite-key';

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ZodValidationPipe());
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();

    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/register')
      .send({ email: 'import-http-suite-a@bingelog.test', password: STRONG_PASSWORD, displayName: 'Import Suite A' })
      .expect(201);
    const loginA = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'import-http-suite-a@bingelog.test', password: STRONG_PASSWORD })
      .expect(200);
    accessTokenA = (loginA.body as AccessTokenResponse).accessToken;

    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/register')
      .send({ email: 'import-http-suite-b@bingelog.test', password: STRONG_PASSWORD, displayName: 'Import Suite B' })
      .expect(201);
    const loginB = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'import-http-suite-b@bingelog.test', password: STRONG_PASSWORD })
      .expect(200);
    accessTokenB = (loginB.body as AccessTokenResponse).accessToken;
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
    await container.stop();
  });

  function httpServer(): Parameters<typeof request>[0] {
    return app.getHttpServer() as Parameters<typeof request>[0];
  }

  function authedA(): { Authorization: string } {
    return { Authorization: `Bearer ${accessTokenA}` };
  }

  function authedB(): { Authorization: string } {
    return { Authorization: `Bearer ${accessTokenB}` };
  }

  describe('POST /api/v1/import', () => {
    it('accepts a valid synthetic zip export -> 202, body matches importJobResponseSchema, sourceFormat detected, totalRecords counted', async () => {
      const response = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', buildSampleExportZip(), 'tvtime-export.zip')
        .expect(202);

      const body: ImportJobResponse = importJobResponseSchema.parse(response.body);
      expect(body.status).toBe('PENDING');
      expect(body.sourceFormat).toBe('v2-consolidated');
      expect(body.totalRecords).toBe(3);
      expect(body).not.toHaveProperty('userId');
      expect(body).not.toHaveProperty('fileChecksum');
    });

    it('persists ImportRecord rows for every parsed row (verified via raw DB count against the job id)', async () => {
      const response = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', buildSampleExportZip(), 'another-export.zip')
        .expect(202);

      const body: ImportJobResponse = importJobResponseSchema.parse(response.body);

      const recordCount = await prisma.importRecord.count({ where: { importJobId: body.id } });

      expect(recordCount).toBe(body.totalRecords);
      expect(recordCount).toBe(3);
    });

    it('is idempotent: re-uploading the exact same file content returns the SAME job id and does not duplicate records', async () => {
      const zip = buildZipBuffer([
        {
          name: 'tracking-prod-records-v2.csv',
          content: ['key,show_id', 'watch-episode-idem-1,500'].join('\n') + '\n',
        },
      ]);

      const first = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', zip, 'idempotent-export.zip')
        .expect(202);
      const firstBody: ImportJobResponse = importJobResponseSchema.parse(first.body);

      const second = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', zip, 'idempotent-export.zip')
        .expect((res) => {
          if (res.status !== 200 && res.status !== 202) {
            throw new Error(`expected 200 or 202 on idempotent re-upload, got ${res.status}`);
          }
        });
      const secondBody: ImportJobResponse = importJobResponseSchema.parse(second.body);

      expect(secondBody.id).toBe(firstBody.id);

      const recordCount = await prisma.importRecord.count({ where: { importJobId: firstBody.id } });
      expect(recordCount).toBe(1);
    });

    it('rejects a request with no file at all -> 400, application/problem+json', async () => {
      const response = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .expect(400);

      expect(response.headers['content-type']).toContain('application/problem+json');
    });

    it('rejects a non-.zip file -> 415, application/problem+json', async () => {
      const response = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', Buffer.from('just some plain text, not a zip'), 'notes.txt')
        .expect(415);

      expect(response.headers['content-type']).toContain('application/problem+json');
    });

    it('rejects a file larger than MAX_IMPORT_FILE_SIZE_BYTES -> 413, application/problem+json', async () => {
      const oversized = Buffer.alloc(MAX_IMPORT_FILE_SIZE_BYTES + 1, 0);

      const response = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', oversized, 'too-big.zip')
        .expect(413);

      expect(response.headers['content-type']).toContain('application/problem+json');
    });

    it('rejects a corrupted/unreadable .zip payload -> 422, application/problem+json (not a 500)', async () => {
      const corrupted = Buffer.from('this has a .zip name but is not a valid zip archive at all');

      const response = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', corrupted, 'corrupted.zip')
        .expect(422);

      expect(response.headers['content-type']).toContain('application/problem+json');
      expect(response.status).not.toBe(500);
    });

    it('rejects an unauthenticated request -> 401', async () => {
      await request(httpServer())
        .post('/api/v1/import')
        .attach('file', buildSampleExportZip(), 'tvtime-export.zip')
        .expect(401);
    });
  });

  describe('GET /api/v1/import/:importJobId', () => {
    it("returns the job's current state, including the persisted totalRecords, for its own owner", async () => {
      const created = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', buildSampleExportZip(), 'get-by-id-export.zip')
        .expect(202);
      const createdBody: ImportJobResponse = importJobResponseSchema.parse(created.body);

      const response = await request(httpServer())
        .get(`/api/v1/import/${createdBody.id}`)
        .set(authedA())
        .expect(200);

      const body: ImportJobResponse = importJobResponseSchema.parse(response.body);
      expect(body.id).toBe(createdBody.id);
      expect(body.totalRecords).toBe(3);
    });

    it("returns 404 when the job belongs to a DIFFERENT user (isolation, anti-enumeration)", async () => {
      const created = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', buildSampleExportZip(), 'isolation-export.zip')
        .expect(202);
      const createdBody: ImportJobResponse = importJobResponseSchema.parse(created.body);

      const response = await request(httpServer())
        .get(`/api/v1/import/${createdBody.id}`)
        .set(authedB())
        .expect(404);

      expect(response.headers['content-type']).toContain('application/problem+json');
    });

    it('returns 404 for a well-formed but entirely unknown job id', async () => {
      await request(httpServer())
        .get('/api/v1/import/00000000-0000-4000-8000-000000000000')
        .set(authedA())
        .expect(404);
    });

    it('returns 400 (not 500) for a malformed (non-UUID) job id', async () => {
      await request(httpServer())
        .get('/api/v1/import/not-a-uuid')
        .set(authedA())
        .expect(400);
    });

    it('rejects an unauthenticated request -> 401', async () => {
      await request(httpServer())
        .get('/api/v1/import/00000000-0000-4000-8000-000000000000')
        .expect(401);
    });
  });

  describe('GET /api/v1/import', () => {
    it("lists only the caller's own import jobs, never another user's", async () => {
      const created = await request(httpServer())
        .post('/api/v1/import')
        .set(authedA())
        .attach('file', buildSampleExportZip(), 'list-export.zip')
        .expect(202);
      const createdBody: ImportJobResponse = importJobResponseSchema.parse(created.body);

      const responseA = await request(httpServer()).get('/api/v1/import').set(authedA()).expect(200);
      const bodyA = (responseA.body as ImportJobResponse[]).map((job) => importJobResponseSchema.parse(job));
      expect(bodyA.some((job) => job.id === createdBody.id)).toBe(true);

      const responseB = await request(httpServer()).get('/api/v1/import').set(authedB()).expect(200);
      const bodyB = (responseB.body as ImportJobResponse[]).map((job) => importJobResponseSchema.parse(job));
      expect(bodyB.some((job) => job.id === createdBody.id)).toBe(false);
    });

    it('rejects an unauthenticated request -> 401', async () => {
      await request(httpServer()).get('/api/v1/import').expect(401);
    });
  });
});

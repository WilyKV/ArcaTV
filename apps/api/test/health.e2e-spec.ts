import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { HealthResponse, ProblemDetails } from '@arcatv/shared';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { ImportJobScheduler } from '../src/import/interface/import-job.scheduler.js';

describe('Health (e2e)', () => {
  let app: INestApplication;
  let httpServer: Parameters<typeof request>[0];

  beforeAll(async () => {
    // This suite deliberately boots the app WITHOUT a database to prove the
    // health/404 HTTP surface works DB-less. Prisma 5.22 validates the
    // datasource URL when PrismaClient is constructed (module compile), so
    // provide a syntactically-valid but never-connected dummy URL.
    process.env['DATABASE_URL'] ??= 'postgresql://unused:unused@127.0.0.1:5432/unused';

    // Neutralize the boot-resume scheduler: it fires at onApplicationBootstrap
    // and would open a (doomed, DB-less) Prisma connection, leaving an async
    // handle that keeps the jest worker from exiting cleanly. This suite only
    // exercises the HTTP surface, so a no-op scheduler keeps it hermetic.
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ImportJobScheduler)
      .useValue({ onApplicationBootstrap: () => undefined, enqueue: () => undefined })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns 200 with an "ok" body', async () => {
    const response = await request(httpServer).get('/api/v1/health').expect(200);
    const body = response.body as HealthResponse;

    expect(body).toMatchObject({ status: 'ok' });
    expect(typeof body.uptimeSeconds).toBe('number');
  });

  it('an unknown route returns an RFC 7807 problem+json 404', async () => {
    const response = await request(httpServer).get('/api/v1/does-not-exist');
    const body = response.body as ProblemDetails;

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(body).toMatchObject({ status: 404 });
  });
});

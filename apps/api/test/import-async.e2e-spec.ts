import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VersioningType, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { ZodValidationPipe } from 'nestjs-zod';
import { importJobResponseSchema, type AccessTokenResponse, type ImportJobResponse } from '@bingelog/shared';
import { describe, expect, it, jest, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter.js';
import { MediaNotFoundError } from '../src/catalog/domain/errors.js';
import { TmdbHttpClient } from '../src/catalog/infrastructure/tmdb-http-client.js';
import { buildZipBuffer } from './fixtures/import/build-test-zip.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * T-f6: this file is the FIRST e2e suite to exercise the async import
 * pipeline end-to-end (upload -> background `ProcessImportJobUseCase.execute`
 * -> TMDB-backed resolution -> terminal `ImportJob` status), on top of the
 * already-implemented T-f5 trigger:
 *
 *   - `ImportController.uploadImport` (apps/api/src/import/interface/import.controller.ts:113)
 *     already calls `this.scheduler.enqueue(job.id, userId)` right after
 *     `CreateImportJobUseCase.execute` and before the 202 response is sent.
 *   - `ImportJobScheduler` (apps/api/src/import/interface/import-job.scheduler.ts)
 *     already implements `enqueue` (fire-and-forget, per-jobId mutex) and
 *     `onApplicationBootstrap` -> `resumeAll()` (re-triggers every job left
 *     PENDING/PROCESSING at boot, via `ImportJobRepositoryPort.findAllRunnable`).
 *
 * So, AS FAR AS THIS INVESTIGATION COULD TELL, no NEW production wiring
 * should be required for this file's happy paths to go green. If a test
 * below fails for a reason OTHER than "TmdbHttpClient mock is incomplete for
 * this test's fixture", treat it as a genuine T-f5/T-f6 integration bug
 * (e.g. a resolver/writer not actually reachable through the real
 * `CatalogModule` DI graph end-to-end) rather than assuming a scaffolding gap.
 *
 * --- TMDB mocking (deterministic, REQUIRED, not new infrastructure) -------
 * Exactly the established pattern already used by catalog-http.e2e-spec.ts /
 * tracking-http.e2e-spec.ts / ratings-http.e2e-spec.ts / etc.:
 * `.overrideProvider(TmdbHttpClient).useValue(tmdbClient)` where `tmdbClient`
 * is a plain object of `jest.fn()`s typed against `TmdbHttpClient`'s real
 * methods. `TmdbHttpClient` is the ONLY external dependency in the whole
 * `ProcessImportJobUseCase` call graph (see resolve-series.use-case.ts /
 * resolve-movie.use-case.ts: everything downstream of it, including the
 * `ResolveByExternalIdCacheRepositoryPort` / catalog Prisma writes / episode
 * lookups, is real Postgres via testcontainers) so overriding it here is
 * both necessary and sufficient for a fully deterministic run.
 *
 * UNLIKE the sibling e2e files, this file does NOT reset `tmdbClient` mocks
 * between tests (no `afterEach(() => jest.clearAllMocks())`). `enqueue()` is
 * fire-and-forget and never awaited by the HTTP layer, so a PREVIOUS test's
 * background processing may still be in flight (or, for the boot-resume
 * test, an entirely separate app instance may still be draining its own
 * `resumeAll()` sweep) when a LATER test starts; clearing mock
 * implementations between tests could turn a genuinely in-flight call into
 * an `undefined`-returning stub and produce a flaky, order-dependent
 * failure. Instead, `tmdbClient.findByExternalId` / `.getShowDetails` are
 * configured ONCE in `beforeAll` as STABLE total functions over every
 * tvdbId/tmdbId any fixture in this file ever produces (see the `RESOLVABLE_*`
 * / `UNRESOLVABLE_*` / `RESUME_*` constants below) — every test in this file
 * shares that single, deterministic mapping.
 *
 * --- Fragile invariant in the SIBLING file (informational, NOT fixed here) -
 * `import-http.e2e-spec.ts` does NOT override `TmdbHttpClient`, yet its
 * uploads ALSO now trigger real background processing via the same
 * `scheduler.enqueue` call (T-f5 already wired). This is currently harmless
 * ONLY because that file's fixture CSV uses columns `key,show_id,episode_id`
 * — `show_id` (not the `s_id` column `tracking-v2.parser.ts` actually reads,
 * see `parseWatchEpisodeRow`/`parseUserSeriesRow`) — so every row there
 * parses as `invalid` (missing `s_id`) BEFORE any resolver/TMDB call is ever
 * made; the background job still runs (touches the real, un-mocked
 * `TmdbHttpClient` instance) but never actually calls it, and settles
 * quickly into `COMPLETED_WITH_ERRORS` with zero network I/O. If that
 * fixture's columns are ever fixed to align with the real `s_id` naming,
 * those e2e uploads would start driving the REAL (un-mocked) `TmdbHttpClient`
 * with a fake `TMDB_API_KEY`, which is a live network dependency and a
 * flakiness/CI-network risk. Flagging this for awareness; out of scope to
 * change here since it is not currently flaky.
 *
 * --- Second Nest app instance / boot-resume mechanic -----------------------
 * The "resume at boot" test mounts a SECOND, fully independent
 * `TestingModule`/`INestApplication` (`Test.createTestingModule({ imports:
 * [AppModule] }).overrideProvider(TmdbHttpClient).useValue(tmdbClient).compile()`),
 * pointed at the SAME `DATABASE_URL` (the env var set once in this file's own
 * `beforeAll`, never mutated afterwards) as the primary `app`. Calling
 * `resumeApp.init()` runs Nest's `onApplicationBootstrap` lifecycle hook on
 * THAT instance's own `ImportJobScheduler`, which is what must observe (via
 * `findAllRunnable`) and resume the job seeded directly in Postgres via
 * `prisma.importJob.create` / `prisma.importRecord.create` (bypassing the
 * HTTP upload entirely — this is the "process crashed mid-PROCESSING and
 * restarted" scenario, not a normal upload). `app` (the primary instance)
 * deliberately does NOT re-poll its own bootstrap: its ONE
 * `onApplicationBootstrap` sweep already ran, empty, during this file's own
 * `beforeAll`, before the seeded job existed. Polling for the result uses
 * `app`'s already-running HTTP server (`httpServer()`) — any Nest instance
 * reading the same Postgres row set will report the same job state, so
 * there's no need to stand up HTTP routes on `resumeApp` itself; it exists
 * purely to trigger the bootstrap sweep and is closed at the end of that
 * `it` block.
 *
 * --- Polling strategy -------------------------------------------------------
 * `pollUntilTerminal` below never sleeps a fixed duration and never asserts
 * on a specific INTERMEDIATE state (that would be inherently racy in an e2e
 * test against a real, timing-sensitive background task) — it polls
 * `GET /import/:id` on a short fixed interval up to a generous timeout, and
 * the only thing asserted on every intermediate poll is a WEAK monotonicity
 * property (`processedRecords + unresolvedRecords` never regresses across
 * polls of the same job) that should never legitimately be violated
 * regardless of exact timing. The FINAL, terminal-state counts are asserted
 * precisely once a terminal status is observed.
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PASSWORD = 'Correct-Horse-9!';

// A show whose TVDB id resolves cleanly through the mocked TMDB client, with
// exactly the season/episode the fixtures' `watch-episode` row references.
const RESOLVABLE_SHOW_TVDB_ID = 9101;
const RESOLVABLE_SHOW_TMDB_ID = 42101;

// A TVDB id the mock deliberately never matches (MediaNotFoundError) --
// drives the `unresolvedRecords > 0` / COMPLETED_WITH_ERRORS branch.
const UNRESOLVABLE_SHOW_TVDB_ID = 9999;

// A second, distinct show used only by the boot-resume scenario, so that
// scenario's assertions cannot be accidentally satisfied by leftover state
// from the upload-and-poll scenario.
const RESUME_SHOW_TVDB_ID = 9301;
const RESUME_SHOW_TMDB_ID = 42301;

const V2_CONSOLIDATED_ENTRY_NAME = 'tracking-prod-records-v2.csv';

interface ShowFicheLike {
  tmdbId: number;
  tvdbId: number | null;
  imdbId: string | null;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  firstAirDate: string | null;
}

function buildShowFiche(tmdbId: number, tvdbId: number, title: string): ShowFicheLike {
  return {
    tmdbId,
    tvdbId,
    imdbId: null,
    title,
    originalTitle: null,
    overview: null,
    posterPath: null,
    firstAirDate: null,
  };
}

function buildShowDetails(
  tmdbId: number,
  tvdbId: number,
  title: string,
  episodesBySeason: Array<{ seasonNumber: number; episodeNumbers: number[] }>,
) {
  return {
    show: buildShowFiche(tmdbId, tvdbId, title),
    seasons: episodesBySeason.map(({ seasonNumber, episodeNumbers }) => ({
      season: {
        tmdbId: null,
        seasonNumber,
        title: `Season ${seasonNumber}`,
        overview: null,
        posterPath: null,
        airDate: null,
      },
      episodes: episodeNumbers.map((episodeNumber) => ({
        tmdbId: null,
        episodeNumber,
        title: `Episode ${episodeNumber}`,
        overview: null,
        airDate: null,
        runtimeMinutes: null,
      })),
    })),
  };
}

/**
 * One `followed-series` row + one resolvable `watch-episode` row (same show)
 * + one deliberately UNRESOLVABLE `watch-episode` row -> after processing:
 * totalRecords=3, processedRecords=2, unresolvedRecords=1 -> terminal status
 * `COMPLETED_WITH_ERRORS`. `label` only varies `series_name` so repeated
 * calls with different labels produce different file bytes (hence different
 * `fileChecksum`s), avoiding the create-import-job idempotency dedup
 * (apps/api/src/import/application/use-cases/create-import-job.use-case.ts)
 * from collapsing distinct test uploads into the SAME job.
 */
function buildAsyncFlowCsv(label: string): string {
  return (
    [
      'key,s_id,series_name,is_archived,is_for_later,followed_at,season_number,episode_number,episode_id,created_at',
      `user-series-1,${RESOLVABLE_SHOW_TVDB_ID},Async Flow Show (${label}),false,false,2024-01-01 00:00:00,,,,`,
      `watch-episode-1,${RESOLVABLE_SHOW_TVDB_ID},Async Flow Show (${label}),,,,1,1,55001,2024-01-02 00:00:00`,
      `watch-episode-2,${UNRESOLVABLE_SHOW_TVDB_ID},Unresolvable Show (${label}),,,,1,1,55002,2024-01-03 00:00:00`,
    ].join('\n') + '\n'
  );
}

function buildAsyncFlowZip(label: string): Buffer {
  return buildZipBuffer([{ name: V2_CONSOLIDATED_ENTRY_NAME, content: buildAsyncFlowCsv(label) }]);
}

const TERMINAL_STATUSES: ReadonlySet<ImportJobResponse['status']> = new Set([
  'COMPLETED',
  'COMPLETED_WITH_ERRORS',
  'FAILED',
]);

describe('import ASYNC processing (e2e) — T-f6', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let app: INestApplication;
  let accessTokenA: string;
  let accessTokenB: string;
  let userIdA: string;
  let tmdbClient: {
    searchByTitle: jest.Mock;
    getMovieDetails: jest.Mock<TmdbHttpClient['getMovieDetails']>;
    getShowDetails: jest.Mock<TmdbHttpClient['getShowDetails']>;
    findByExternalId: jest.Mock<TmdbHttpClient['findByExternalId']>;
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('bingelog_test')
      .withUsername('bingelog')
      .withPassword('bingelog')
      .start();

    const databaseUrl = container.getConnectionUri();
    process.env['DATABASE_URL'] = databaseUrl;
    process.env['JWT_ACCESS_SECRET'] = 'test-access-secret-not-used-in-production';
    process.env['TMDB_API_KEY'] = 'import-async-suite-key';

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

    // Stable, total mapping for every tvdbId/tmdbId this file's fixtures
    // ever produce -- see the file-level NOTE for why this is configured
    // ONCE here rather than per-test / reset in an afterEach.
    tmdbClient.findByExternalId.mockImplementation((query: { tvdbId?: number; imdbId?: string }) => {
      if (query.tvdbId === RESOLVABLE_SHOW_TVDB_ID) {
        return Promise.resolve({
          mediaType: 'SHOW' as const,
          data: { show: buildShowFiche(RESOLVABLE_SHOW_TMDB_ID, RESOLVABLE_SHOW_TVDB_ID, 'Async Flow Show'), seasons: [] },
        });
      }
      if (query.tvdbId === RESUME_SHOW_TVDB_ID) {
        return Promise.resolve({
          mediaType: 'SHOW' as const,
          data: { show: buildShowFiche(RESUME_SHOW_TMDB_ID, RESUME_SHOW_TVDB_ID, 'Resume Test Show'), seasons: [] },
        });
      }
      // Includes UNRESOLVABLE_SHOW_TVDB_ID and anything else: deliberately
      // "not found", never a network call -- ResolveMediaByExternalIdUseCase
      // catches this and maps it to `{ status: 'not_found' }`.
      throw new MediaNotFoundError();
    });

    tmdbClient.getShowDetails.mockImplementation((tmdbId: number) => {
      if (tmdbId === RESOLVABLE_SHOW_TMDB_ID) {
        return Promise.resolve(
          buildShowDetails(RESOLVABLE_SHOW_TMDB_ID, RESOLVABLE_SHOW_TVDB_ID, 'Async Flow Show', [
            { seasonNumber: 1, episodeNumbers: [1] },
          ]),
        );
      }
      if (tmdbId === RESUME_SHOW_TMDB_ID) {
        return Promise.resolve(buildShowDetails(RESUME_SHOW_TMDB_ID, RESUME_SHOW_TVDB_ID, 'Resume Test Show', []));
      }
      throw new Error(`Unexpected tmdbId ${tmdbId} passed to getShowDetails in this async-flow e2e suite.`);
    });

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
      .send({ email: 'import-async-suite-a@bingelog.test', password: STRONG_PASSWORD, displayName: 'Import Async A' })
      .expect(201);
    const loginA = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'import-async-suite-a@bingelog.test', password: STRONG_PASSWORD })
      .expect(200);
    accessTokenA = (loginA.body as AccessTokenResponse).accessToken;

    const userA = await prisma.user.findFirstOrThrow({ where: { email: 'import-async-suite-a@bingelog.test' } });
    userIdA = userA.id;

    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/register')
      .send({ email: 'import-async-suite-b@bingelog.test', password: STRONG_PASSWORD, displayName: 'Import Async B' })
      .expect(201);
    const loginB = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/v1/auth/login')
      .send({ email: 'import-async-suite-b@bingelog.test', password: STRONG_PASSWORD })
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

  /**
   * Polls `GET /import/:id` until a terminal status is observed, or throws
   * once `timeoutMs` elapses. See the file-level NOTE ("Polling strategy")
   * for why this deliberately never sleeps a fixed duration and never
   * asserts a specific intermediate state.
   */
  async function pollUntilTerminal(
    server: Parameters<typeof request>[0],
    jobId: string,
    authHeader: { Authorization: string },
    options: { timeoutMs?: number; intervalMs?: number } = {},
  ): Promise<ImportJobResponse> {
    const timeoutMs = options.timeoutMs ?? 20_000;
    const intervalMs = options.intervalMs ?? 250;
    const deadline = Date.now() + timeoutMs;
    let lastProgressSum = -1;

    for (;;) {
      const response = await request(server).get(`/api/v1/import/${jobId}`).set(authHeader).expect(200);
      const body = importJobResponseSchema.parse(response.body);

      // Weak, deterministic monotonicity check -- see "Polling strategy".
      const progressSum = body.processedRecords + body.unresolvedRecords;
      expect(progressSum).toBeGreaterThanOrEqual(lastProgressSum);
      lastProgressSum = progressSum;

      if (TERMINAL_STATUSES.has(body.status)) {
        return body;
      }
      if (Date.now() > deadline) {
        throw new Error(
          `Import job ${jobId} did not reach a terminal status within ${timeoutMs}ms ` +
            `(last status: ${body.status}, processedRecords=${body.processedRecords}, ` +
            `unresolvedRecords=${body.unresolvedRecords}).`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  describe('upload -> background processing -> polling to completion', () => {
    it(
      'reaches a terminal status (COMPLETED_WITH_ERRORS: 2 resolved, 1 unresolved) without any further user action, and completedAt becomes non-null',
      async () => {
        const uploadResponse = await request(httpServer())
          .post('/api/v1/import')
          .set(authedA())
          .attach('file', buildAsyncFlowZip('upload-poll'), 'async-flow-export.zip')
          .expect(202);
        const created: ImportJobResponse = importJobResponseSchema.parse(uploadResponse.body);

        expect(created.status).toBe('PENDING');
        expect(created.totalRecords).toBe(3);
        expect(created.completedAt).toBeNull();

        const finalJob = await pollUntilTerminal(httpServer(), created.id, authedA(), { timeoutMs: 20_000 });

        expect(finalJob.status).toBe('COMPLETED_WITH_ERRORS');
        expect(finalJob.completedAt).not.toBeNull();
        expect(finalJob.startedAt).not.toBeNull();
        expect(finalJob.totalRecords).toBe(3);
        expect(finalJob.processedRecords).toBe(2);
        expect(finalJob.unresolvedRecords).toBe(1);

        // Cross-check against the raw DB rows the use-case actually wrote,
        // independent of GetImportJobUseCase's own counter bookkeeping.
        const [resolvedCount, unresolvedCount] = await Promise.all([
          prisma.importRecord.count({ where: { importJobId: created.id, status: 'RESOLVED' } }),
          prisma.importRecord.count({ where: { importJobId: created.id, status: 'UNRESOLVED' } }),
        ]);
        expect(resolvedCount).toBe(2);
        expect(unresolvedCount).toBe(1);
      },
      30_000,
    );
  });

  describe('crash-recovery: resuming a PROCESSING job at a new instance boot', () => {
    it(
      'finishes a job seeded directly at PROCESSING with PENDING records once a NEW Nest app instance boots on the same database, with no HTTP action from the user',
      async () => {
        const seededJob = await prisma.importJob.create({
          data: {
            userId: userIdA,
            status: 'PROCESSING',
            sourceFormat: 'v2-consolidated',
            fileName: 'resume-after-crash.zip',
            totalRecords: 1,
            startedAt: new Date(),
          },
        });
        await prisma.importRecord.create({
          data: {
            importJobId: seededJob.id,
            rowNumber: 1,
            status: 'PENDING',
            rawPayload: {
              fileTag: V2_CONSOLIDATED_ENTRY_NAME,
              columns: {
                key: 'user-series-1',
                s_id: String(RESUME_SHOW_TVDB_ID),
                series_name: 'Resume Test Show',
                is_archived: 'false',
                is_for_later: 'false',
                followed_at: '2024-01-05 00:00:00',
              },
            },
          },
        });

        // See the file-level NOTE ("Second Nest app instance / boot-resume
        // mechanic") for why a whole SECOND app is mounted here, and why
        // polling afterwards still goes through the PRIMARY `app`'s server.
        const resumeModuleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
          .overrideProvider(TmdbHttpClient)
          .useValue(tmdbClient)
          .compile();
        const resumeApp = resumeModuleRef.createNestApplication();
        resumeApp.setGlobalPrefix('api');
        resumeApp.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
        resumeApp.useGlobalPipes(new ZodValidationPipe());
        resumeApp.useGlobalFilters(new ProblemDetailsFilter());

        try {
          await resumeApp.init(); // triggers onApplicationBootstrap -> ImportJobScheduler.resumeAll()

          const finalJob = await pollUntilTerminal(httpServer(), seededJob.id, authedA(), { timeoutMs: 20_000 });

          expect(finalJob.status).toBe('COMPLETED');
          expect(finalJob.completedAt).not.toBeNull();
          expect(finalJob.processedRecords).toBe(1);
          expect(finalJob.unresolvedRecords).toBe(0);
        } finally {
          await resumeApp.close();
        }
      },
      30_000,
    );
  });

  describe('isolation holds throughout the async lifecycle (non-regression)', () => {
    it(
      "returns 404 (not 403) for another user's job even while it is still being processed in the background",
      async () => {
        const uploadResponse = await request(httpServer())
          .post('/api/v1/import')
          .set(authedA())
          .attach('file', buildAsyncFlowZip('isolation'), 'async-isolation-export.zip')
          .expect(202);
        const created: ImportJobResponse = importJobResponseSchema.parse(uploadResponse.body);

        // Deliberately queried immediately, WITHOUT waiting for the
        // background job to settle -- isolation must hold at every point of
        // the async lifecycle (PENDING, mid-PROCESSING, terminal), not just
        // once the job is done.
        const response = await request(httpServer())
          .get(`/api/v1/import/${created.id}`)
          .set(authedB())
          .expect(404);
        expect(response.headers['content-type']).toContain('application/problem+json');

        // Drain the job to a terminal state so it doesn't leave a dangling
        // background write racing against this file's `afterAll` teardown.
        await pollUntilTerminal(httpServer(), created.id, authedA(), { timeoutMs: 20_000 });
      },
      30_000,
    );
  });
});

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';

import { PrismaImportRepository } from '../src/import/infrastructure/prisma-import.repository.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
// T-c1 (RED): this type does not exist in import-record-repository.port.ts yet
// — see the NOTE block below. Importing it here is intentional: until the
// Green-phase developer adds it, this whole spec file fails to type-check
// (ts-jest surfaces that as every test in the file failing), which is the
// expected Red state for a not-yet-written contract.
import type { ImportRecordStatus } from '../src/import/application/ports/import-record-repository.port.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Real Postgres, real repository, no mocks — verifies the two properties a
 * unit test cannot: the `@@unique([userId, fileChecksum])` constraint on
 * `ImportJob` (schema.prisma) actually rejects a duplicate at the DB level,
 * and every lookup method (`findByChecksum`, `findById`, `findAllByUser`) is
 * properly scoped by `userId` — one user must never be able to read another
 * user's ImportJob/ImportRecord rows. Same disposable-Postgres-container
 * pattern as `apps/api/test/catalog-cache.integration-spec.ts` and
 * `apps/api/test/prisma-constraints.integration-spec.ts`: a fresh container
 * per file, `prisma migrate deploy` run once in `beforeAll`, no shared
 * fixture/truncation between tests (each test picks its own distinct,
 * descriptive fixture data instead).
 *
 * Expected contract for the (not-yet-written) production module — ONE class
 * implementing both `ImportJobRepositoryPort` and `ImportRecordRepositoryPort`
 * (apps/api/src/import/application/ports/import-job-repository.port.ts and
 * import-record-repository.port.ts), following the same one-class-per-module
 * convention as `PrismaTrackingRepository` / `PrismaCatalogCacheRepository`:
 *
 *   export class PrismaImportRepository {
 *     constructor(prisma: PrismaService);
 *
 *     findByChecksum(userId: string, checksum: string): Promise<ImportJobRecord | null>;
 *
 *     create(input: {
 *       userId: string;
 *       status: ImportStatus;
 *       sourceFormat: string;
 *       fileName: string;
 *       fileChecksum: string;
 *       totalRecords: number;
 *     }): Promise<ImportJobRecord>;
 *
 *     findById(jobId: string, userId: string): Promise<ImportJobRecord | null>;
 *
 *     findAllByUser(userId: string): Promise<ImportJobRecord[]>;
 *
 *     createManyRaw(
 *       jobId: string,
 *       records: Array<{ rowNumber: number; rawPayload: unknown }>,
 *     ): Promise<void>;
 *   }
 *
 * `ImportJobRecord`'s date fields (`startedAt`, `completedAt`, `createdAt`)
 * are the internal repository-return shape — this spec only asserts on the
 * fields that matter for idempotence/isolation (id, userId, status,
 * fileChecksum), not on their exact Date-vs-string representation, so it
 * stays agnostic to that choice.
 *
 * ----------------------------------------------------------------------------
 * T-c1 ADDENDUM — "Fondation statut record + extensions repository"
 * ----------------------------------------------------------------------------
 * This tranche replaces `ImportRecord.resolved: Boolean` with a 4-state enum
 * `status`, and adds the two job-lifecycle transition methods the resumable
 * pipeline (later tranches) will drive off of. The record's `status` IS the
 * crash-recovery cursor: after a crash mid-import, resumption re-processes
 * exactly the records still in `PENDING` (via `findByJobAndStatus(jobId,
 * 'PENDING')`) — it never re-derives "what's left to do" any other way.
 *
 * 1) PRISMA MIGRATION (new folder under apps/api/prisma/migrations/, name
 *    pattern `YYYYMMDDHHMMSS_add_import_record_status`, after the existing
 *    `20260707000000_add_ratings_score_range_check`). Prisma's own migrate-dev
 *    diffing cannot express "convert data then drop a column" in one pass, so
 *    this migration.sql must be hand-written (or generated with
 *    `--create-only` then edited) in this exact order:
 *
 *      -- 1. new enum type (mirrors ImportStatus's own @@map convention)
 *      CREATE TYPE "import_record_status" AS ENUM ('PENDING', 'RESOLVED', 'UNRESOLVED', 'IGNORED');
 *
 *      -- 2. add the column, defaulting every row (existing AND future,
 *      --    until the default is later relied upon by createManyRaw) to
 *      --    PENDING
 *      ALTER TABLE "import_records" ADD COLUMN "status" "import_record_status" NOT NULL DEFAULT 'PENDING';
 *
 *      -- 3. data migration: existing resolved=true rows become RESOLVED,
 *      --    resolved=false rows stay PENDING (already the column default,
 *      --    but the UPDATE is still needed for the true rows) — this MUST
 *      --    run before the column backing `resolved` is dropped
 *      UPDATE "import_records" SET "status" = 'RESOLVED' WHERE "resolved" = true;
 *
 *      -- 4. drop the old boolean now that every row has been converted
 *      ALTER TABLE "import_records" DROP COLUMN "resolved";
 *
 *      -- 5. composite index backing findByJobAndStatus's WHERE clause
 *      CREATE INDEX "import_records_import_job_id_status_idx" ON "import_records"("import_job_id", "status");
 *
 *    (Prisma's default index-naming convention: `<table>_<col1>_<col2>_idx`.)
 *
 * 2) schema.prisma changes:
 *
 *      enum ImportRecordStatus {
 *        PENDING
 *        RESOLVED
 *        UNRESOLVED
 *        IGNORED
 *
 *        @@map("import_record_status")
 *      }
 *
 *      model ImportRecord {
 *        id             String             @id @default(uuid(7)) @db.Uuid
 *        importJobId    String             @map("import_job_id") @db.Uuid
 *        rowNumber      Int?               @map("row_number")
 *        rawPayload     Json               @map("raw_payload")
 *        status         ImportRecordStatus @default(PENDING)
 *        resolutionNote String?            @map("resolution_note")
 *        createdAt      DateTime           @default(now()) @map("created_at") @db.Timestamptz(3)
 *
 *        importJob ImportJob @relation(fields: [importJobId], references: [id], onDelete: Cascade)
 *
 *        @@index([importJobId])
 *        @@index([importJobId, status])
 *        @@map("import_records")
 *      }
 *
 *    (`resolved` is REMOVED entirely — replaced by `status`. Keep the
 *    existing single-column `@@index([importJobId])` alongside the new
 *    composite one: other, not-yet-written queries may still want to scan a
 *    whole job's records regardless of status.)
 *
 * 3) Port changes (application/ports — NOT edited by this Red-phase spec,
 *    left for Green):
 *
 *      // import-record-repository.port.ts
 *      export type ImportRecordStatus = 'PENDING' | 'RESOLVED' | 'UNRESOLVED' | 'IGNORED';
 *      export interface ImportRecordRow {
 *        id: string;
 *        rowNumber: number | null;
 *        rawPayload: unknown;
 *      }
 *
 *    SUPERSEDED by the T-c4 ADDENDUM further below: `createdAt` was added as
 *    a REQUIRED field on `ImportRecordRow`. See that addendum, and the
 *    "returns rows shaped as..." / "populates createdAt..." tests in the
 *    `findByJobAndStatus` describe block, for the up-to-date contract.
 *      export interface ImportRecordRepositoryPort {
 *        createManyRaw(jobId: string, records: Array<{ rowNumber: number; rawPayload: unknown }>): Promise<void>;
 *        findByJobAndStatus(jobId: string, status: ImportRecordStatus): Promise<ImportRecordRow[]>;
 *        updateStatus(recordId: string, status: ImportRecordStatus, resolutionNote: string | null): Promise<void>;
 *      }
 *
 *      // import-job-repository.port.ts — ImportJobRepositoryPort gains:
 *      markProcessing(jobId: string, startedAt: string): Promise<void>;
 *      finalize(jobId: string, input: {
 *        status: 'COMPLETED' | 'COMPLETED_WITH_ERRORS';
 *        processedRecords: number;
 *        unresolvedRecords: number;
 *        completedAt: string;
 *      }): Promise<void>;
 *
 * 4) `createManyRaw` behavior change: rows it inserts must now come out
 *    `status: 'PENDING'` (via the schema default — no need to pass `status`
 *    explicitly in the `createMany` call, though doing so is also fine) —
 *    see the renamed test below (was "defaults ... to resolved: false").
 *
 * 5) `findByJobAndStatus` isolation: scoped ONLY by `jobId`, not `userId` —
 *    by the time this method is called, the job has already been resolved
 *    for the current user via `ImportJobRepositoryPort.findById(jobId,
 *    userId)` one layer up (same pattern as `createManyRaw`, which also only
 *    takes a `jobId`). Do NOT add a `userId` parameter to this method.
 *
 * 6) Existing-usage check performed for this tranche: `resolved` (the
 *    boolean column) was referenced in exactly ONE place across
 *    `apps/api/src` and `apps/api/test` — the test renamed below. No
 *    use-case, controller, DTO or other spec (including
 *    `create-import-job.use-case.ts` / `.spec.ts`) reads or writes
 *    `ImportRecord.resolved` — none of that production code needs changing
 *    for this tranche.
 * ============================================================================
 */
describe('import repositories (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let repository: PrismaImportRepository;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('bingelog_test')
      .withUsername('bingelog')
      .withPassword('bingelog')
      .start();

    const databaseUrl = container.getConnectionUri();

    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      cwd: apiRootDir,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
    });

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // `PrismaService` is just `PrismaClient` plus Nest lifecycle hooks this
    // repository-only test never triggers — a plain `PrismaClient` connected
    // to the test container is structurally compatible.
    repository = new PrismaImportRepository(prisma as unknown as PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  async function createUser(email: string) {
    return prisma.user.create({
      data: { email, passwordHash: 'test-hash', displayName: 'Test User' },
    });
  }

  /**
   * T-c1: direct-Prisma fixture helper (bypasses the repository) so tests can
   * seed an `ImportRecord` in any status — `createManyRaw` only ever
   * produces `PENDING` rows, so `RESOLVED`/`UNRESOLVED`/`IGNORED` fixtures
   * for `findByJobAndStatus`/`updateStatus` tests must be created this way.
   * Only compiles once the Green-phase developer has added the `status`
   * column to `ImportRecord` (schema.prisma) and removed `resolved` — see
   * the T-c1 ADDENDUM at the top of this file.
   */
  async function createRecordWithStatus(
    jobId: string,
    status: ImportRecordStatus,
    overrides: { rowNumber?: number; rawPayload?: unknown; resolutionNote?: string | null } = {},
  ) {
    return prisma.importRecord.create({
      data: {
        importJobId: jobId,
        rowNumber: overrides.rowNumber ?? 1,
        rawPayload: overrides.rawPayload ?? {
          fileTag: 'tracking-v2',
          columns: {},
        },
        status,
        resolutionNote: overrides.resolutionNote ?? null,
      },
    });
  }

  describe('create — persists a new ImportJob', () => {
    it('creates a PENDING ImportJob carrying the supplied checksum', async () => {
      const user = await createUser('import-create@bingelog.test');

      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-create-1',
        totalRecords: 5,
      });

      expect(job.status).toBe('PENDING');
      expect(job.fileChecksum).toBe('checksum-create-1');
      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.userId).toBe(user.id);
      expect(row.fileChecksum).toBe('checksum-create-1');
      expect(row.totalRecords).toBe(5);
    });
  });

  describe('findByChecksum — idempotence lookup, isolated by userId', () => {
    it('finds a job by (userId, checksum) after it was created', async () => {
      const user = await createUser('import-find-checksum@bingelog.test');
      const created = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-find-1',
        totalRecords: 2,
      });

      const found = await repository.findByChecksum(user.id, 'checksum-find-1');

      expect(found?.id).toBe(created.id);
    });

    it('returns null for a checksum that was never ingested', async () => {
      const user = await createUser('import-find-checksum-miss@bingelog.test');

      const found = await repository.findByChecksum(user.id, 'checksum-that-never-existed');

      expect(found).toBeNull();
    });

    it('returns null when the SAME checksum exists but for a DIFFERENT user (isolation)', async () => {
      const owner = await createUser('import-isolation-owner@bingelog.test');
      const stranger = await createUser('import-isolation-stranger@bingelog.test');
      await repository.create({
        userId: owner.id,
        status: 'COMPLETED',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-shared-content',
        totalRecords: 1,
      });

      const foundByStranger = await repository.findByChecksum(stranger.id, 'checksum-shared-content');
      const foundByOwner = await repository.findByChecksum(owner.id, 'checksum-shared-content');

      expect(foundByStranger).toBeNull();
      expect(foundByOwner).not.toBeNull();
    });
  });

  describe('findById — isolated by userId', () => {
    it('finds a job by its own id for its owning user', async () => {
      const user = await createUser('import-find-by-id@bingelog.test');
      const created = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'legacy',
        fileName: 'legacy-export.zip',
        fileChecksum: 'checksum-find-by-id-1',
        totalRecords: 0,
      });

      const found = await repository.findById(created.id, user.id);

      expect(found?.id).toBe(created.id);
    });

    it('returns null when a DIFFERENT user requests a job id they do not own (isolation)', async () => {
      const owner = await createUser('import-find-by-id-owner@bingelog.test');
      const stranger = await createUser('import-find-by-id-stranger@bingelog.test');
      const created = await repository.create({
        userId: owner.id,
        status: 'PENDING',
        sourceFormat: 'legacy',
        fileName: 'legacy-export.zip',
        fileChecksum: 'checksum-find-by-id-2',
        totalRecords: 0,
      });

      const found = await repository.findById(created.id, stranger.id);

      expect(found).toBeNull();
    });

    it('returns null for a job id that does not exist at all', async () => {
      const user = await createUser('import-find-by-id-miss@bingelog.test');

      const found = await repository.findById('00000000-0000-0000-0000-000000000000', user.id);

      expect(found).toBeNull();
    });
  });

  describe('findAllByUser — isolated by userId', () => {
    it("returns only the requesting user's own jobs, never another user's", async () => {
      const userA = await createUser('import-list-a@bingelog.test');
      const userB = await createUser('import-list-b@bingelog.test');
      const jobA1 = await repository.create({
        userId: userA.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'a1.zip',
        fileChecksum: 'checksum-list-a1',
        totalRecords: 1,
      });
      const jobA2 = await repository.create({
        userId: userA.id,
        status: 'COMPLETED',
        sourceFormat: 'v2-consolidated',
        fileName: 'a2.zip',
        fileChecksum: 'checksum-list-a2',
        totalRecords: 2,
      });
      await repository.create({
        userId: userB.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'b1.zip',
        fileChecksum: 'checksum-list-b1',
        totalRecords: 3,
      });

      const jobsForA = await repository.findAllByUser(userA.id);

      expect(jobsForA.map((job) => job.id).sort()).toEqual([jobA1.id, jobA2.id].sort());
    });

    it('returns an empty array for a user with no import jobs at all', async () => {
      const user = await createUser('import-list-empty@bingelog.test');

      const jobs = await repository.findAllByUser(user.id);

      expect(jobs).toEqual([]);
    });
  });

  describe('createManyRaw — persists raw ImportRecord rows linked to their job', () => {
    it('inserts one ImportRecord per supplied row, linked to the job, with the JSON payload round-tripping exactly', async () => {
      const user = await createUser('import-records@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-records-1',
        totalRecords: 2,
      });
      const rawPayloadRow1 = { fileTag: 'tracking-v2', columns: { series_name: 'Breaking Bad' } };
      const rawPayloadRow2 = { fileTag: 'tracking-v2', columns: { series_name: 'The Wire' } };

      await repository.createManyRaw(job.id, [
        { rowNumber: 1, rawPayload: rawPayloadRow1 },
        { rowNumber: 2, rawPayload: rawPayloadRow2 },
      ]);

      const records = await prisma.importRecord.findMany({
        where: { importJobId: job.id },
        orderBy: { rowNumber: 'asc' },
      });
      expect(records).toHaveLength(2);
      const [firstRecord, secondRecord] = records;
      if (firstRecord === undefined || secondRecord === undefined) {
        throw new Error('fixture invariant: records must contain exactly 2 rows');
      }
      expect(firstRecord.rowNumber).toBe(1);
      expect(firstRecord.rawPayload).toEqual(rawPayloadRow1);
      expect(secondRecord.rowNumber).toBe(2);
      expect(secondRecord.rawPayload).toEqual(rawPayloadRow2);
    });

    it('defaults every inserted ImportRecord to status: PENDING (T-c1 — replaces the old resolved:false default)', async () => {
      // NOTE FOR THE GREEN-PHASE DEVELOPER: this test used to assert
      // `record.resolved === false`. Now that `resolved` is dropped in favor
      // of the `status` enum (see the T-c1 ADDENDUM in this file's top
      // doc-comment), the equivalent assertion is `record.status ===
      // 'PENDING'` — PENDING is both the schema column default AND the
      // status createManyRaw's freshly-inserted rows must carry, since
      // PENDING is what marks a record as "not yet processed" for the
      // crash-recovery cursor (`findByJobAndStatus`).
      const user = await createUser('import-records-status-pending@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-records-2',
        totalRecords: 1,
      });

      await repository.createManyRaw(job.id, [{ rowNumber: 1, rawPayload: { fileTag: 'x', columns: {} } }]);

      const [record] = await prisma.importRecord.findMany({ where: { importJobId: job.id } });
      if (record === undefined) {
        throw new Error('fixture invariant: expected exactly one ImportRecord to have been created');
      }
      expect(record.status).toBe('PENDING');
    });

    it('supports being called with an empty array (an archive with zero relevant rows) without error', async () => {
      const user = await createUser('import-records-empty@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'unknown',
        fileName: 'empty.zip',
        fileChecksum: 'checksum-records-empty',
        totalRecords: 0,
      });

      await expect(repository.createManyRaw(job.id, [])).resolves.toBeUndefined();
      await expect(prisma.importRecord.count({ where: { importJobId: job.id } })).resolves.toBe(0);
    });
  });

  describe('UNIQUE(userId, fileChecksum) constraint', () => {
    it('rejects creating a second ImportJob with the same (userId, fileChecksum) pair', async () => {
      const user = await createUser('import-unique-constraint@bingelog.test');
      await repository.create({
        userId: user.id,
        status: 'COMPLETED',
        sourceFormat: 'v2-consolidated',
        fileName: 'first-upload.zip',
        fileChecksum: 'checksum-duplicate',
        totalRecords: 4,
      });

      await expect(
        repository.create({
          userId: user.id,
          status: 'PENDING',
          sourceFormat: 'v2-consolidated',
          fileName: 'second-upload-same-content.zip',
          fileChecksum: 'checksum-duplicate',
          totalRecords: 4,
        }),
      ).rejects.toThrow();

      await expect(
        prisma.importJob.count({ where: { userId: user.id, fileChecksum: 'checksum-duplicate' } }),
      ).resolves.toBe(1);
    });

    it('allows the SAME checksum for two DIFFERENT users (the unique constraint is per-user, not global)', async () => {
      const userA = await createUser('import-unique-per-user-a@bingelog.test');
      const userB = await createUser('import-unique-per-user-b@bingelog.test');
      await repository.create({
        userId: userA.id,
        status: 'COMPLETED',
        sourceFormat: 'v2-consolidated',
        fileName: 'shared-content.zip',
        fileChecksum: 'checksum-shared-across-users',
        totalRecords: 1,
      });

      await expect(
        repository.create({
          userId: userB.id,
          status: 'COMPLETED',
          sourceFormat: 'v2-consolidated',
          fileName: 'shared-content.zip',
          fileChecksum: 'checksum-shared-across-users',
          totalRecords: 1,
        }),
      ).resolves.toMatchObject({ userId: userB.id, fileChecksum: 'checksum-shared-across-users' });
    });
  });

  // ==========================================================================
  // T-c1 — "Fondation statut record + extensions repository"
  // ==========================================================================

  /**
   * ==========================================================================
   * T-c4 ADDENDUM — "Fermer la réserve de fiabilité watchedAt fallback"
   * ==========================================================================
   * `ProcessImportJobUseCase.resolveWatchedAt` (see that use-case's source,
   * around `bufferWatch`/`resolveWatchedAt`) falls back to the owning
   * `ImportRecord`'s own `createdAt` audit timestamp when a watched-episode
   * item's CSV `created_at` column was missing/unparseable
   * (`item.watchedAt === null`). That fallback branch already checks
   * `record.createdAt !== undefined` — but in production today,
   * `PrismaImportRepository.findByJobAndStatus` NEVER populates `createdAt`
   * (it is optional on `ImportRecordRow` and simply omitted from the
   * returned rows). Concretely: today, any real row with an unparseable
   * `created_at` throws (`resolveWatchedAt`'s final branch), it never
   * actually reaches the intended fallback. That's the reliability gap this
   * addendum closes.
   *
   * Confirmed: `ImportRecord` (schema.prisma) already has a `createdAt
   * DateTime @default(now()) @map("created_at") @db.Timestamptz(3)` column —
   * no migration needed, this is a pure read-path fix.
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER:
   *   1. `ImportRecordRow` (application/ports/import-record-repository.port.ts)
   *      — make `createdAt` REQUIRED, not optional: `createdAt: string;`
   *      (drop the `?`). Update that interface's doc comment too: it
   *      currently claims the field is "OPTIONAL and currently never
   *      populated" and explicitly warns not to touch this spec file's
   *      "returns rows shaped as..." test — both are now stale; this
   *      addendum is the intentional, deliberate change that comment
   *      predicted would eventually happen.
   *   2. `PrismaImportRepository.findByJobAndStatus`
   *      (src/import/infrastructure/prisma-import.repository.ts) — select
   *      `createdAt` from Prisma and map it: `createdAt:
   *      record.createdAt.toISOString()` on every returned row.
   *   3. `ProcessImportJobUseCase.resolveWatchedAt` needs no behavior change
   *      — it already reads `record.createdAt` correctly; it was only ever
   *      starved of real data by the repository. Its own spec
   *      (process-import-job.use-case.spec.ts) mocks the repository
   *      directly and is unaffected by this repository-level change.
   *   4. Do not widen `findByJobAndStatus`'s isolation contract — this
   *      change is read-shape only, `jobId`-scoping is untouched.
   * ==========================================================================
   */
  describe('findByJobAndStatus — returns only the records of ONE job matching ONE status', () => {
    it('returns only the PENDING record when sibling records of the same job are RESOLVED/UNRESOLVED/IGNORED', async () => {
      const user = await createUser('import-status-mixed@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-status-mixed',
        totalRecords: 4,
      });
      const pending = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 1 });
      await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: 2 });
      await createRecordWithStatus(job.id, 'UNRESOLVED', { rowNumber: 3 });
      await createRecordWithStatus(job.id, 'IGNORED', { rowNumber: 4 });

      const found = await repository.findByJobAndStatus(job.id, 'PENDING');

      expect(found.map((row) => row.id)).toEqual([pending.id]);
    });

    it('does not leak records belonging to a DIFFERENT job even when their status matches the query', async () => {
      const user = await createUser('import-status-other-job@bingelog.test');
      const jobA = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'a.zip',
        fileChecksum: 'checksum-status-job-a',
        totalRecords: 1,
      });
      const jobB = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'b.zip',
        fileChecksum: 'checksum-status-job-b',
        totalRecords: 1,
      });
      const recordA = await createRecordWithStatus(jobA.id, 'PENDING', { rowNumber: 1 });
      await createRecordWithStatus(jobB.id, 'PENDING', { rowNumber: 1 });

      const foundForJobA = await repository.findByJobAndStatus(jobA.id, 'PENDING');

      expect(foundForJobA.map((row) => row.id)).toEqual([recordA.id]);
    });

    it('returns an empty array when the job has records, but none in the requested status', async () => {
      const user = await createUser('import-status-empty-result@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-status-empty-result',
        totalRecords: 1,
      });
      await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: 1 });

      const found = await repository.findByJobAndStatus(job.id, 'PENDING');

      expect(found).toEqual([]);
    });

    it('returns rows shaped as { id, rowNumber, rawPayload, createdAt }, with rawPayload round-tripping exactly (ImportRecordRow)', async () => {
      const user = await createUser('import-status-row-shape@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-status-row-shape',
        totalRecords: 1,
      });
      const rawPayload = { fileTag: 'tracking-v2', columns: { series_name: 'Fargo' } };
      const created = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 7, rawPayload });

      const [row] = await repository.findByJobAndStatus(job.id, 'PENDING');

      // `toMatchObject` (not a strict `toEqual`) so this assertion only pins
      // down the fields that must round-trip exactly; `createdAt` — required
      // per the T-c4 addendum above — is asserted separately below as it is
      // a server-generated timestamp, not a value the fixture controls.
      expect(row).toMatchObject({ id: created.id, rowNumber: 7, rawPayload });
      expect(row?.createdAt).toEqual(expect.any(String));
      expect(row?.createdAt).not.toBe('');
      expect(Number.isNaN(Date.parse(row?.createdAt ?? ''))).toBe(false);
    });

    it("populates createdAt with the ImportRecord row's own DB-stamped creation timestamp (T-c4 — closes the watchedAt fallback reliability gap)", async () => {
      const user = await createUser('import-status-created-at@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-status-created-at',
        totalRecords: 1,
      });
      const created = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 1 });

      const [row] = await repository.findByJobAndStatus(job.id, 'PENDING');

      // Compare against the DB's own audit timestamp for this exact record
      // (not `Date.now()`/a fixed literal — a real ImportRecord.createdAt is
      // stamped by Postgres at insert time via the schema default).
      expect(row?.createdAt).toBe(created.createdAt.toISOString());
    });
  });

  describe('updateStatus — transitions one record and its resolutionNote, independently of its siblings', () => {
    it('sets status to UNRESOLVED and persists the supplied resolution note', async () => {
      const user = await createUser('import-update-status-unresolved@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-update-status-1',
        totalRecords: 1,
      });
      const record = await createRecordWithStatus(job.id, 'PENDING');

      await repository.updateStatus(record.id, 'UNRESOLVED', 'show tvdb=123 not found');

      const row = await prisma.importRecord.findUniqueOrThrow({ where: { id: record.id } });
      expect(row.status).toBe('UNRESOLVED');
      expect(row.resolutionNote).toBe('show tvdb=123 not found');
    });

    it('clears resolutionNote back to null on a subsequent RESOLVED transition', async () => {
      const user = await createUser('import-update-status-resolved-clears-note@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-update-status-2',
        totalRecords: 1,
      });
      const record = await createRecordWithStatus(job.id, 'PENDING');
      await repository.updateStatus(record.id, 'UNRESOLVED', 'show tvdb=123 not found');

      await repository.updateStatus(record.id, 'RESOLVED', null);

      const row = await prisma.importRecord.findUniqueOrThrow({ where: { id: record.id } });
      expect(row.status).toBe('RESOLVED');
      expect(row.resolutionNote).toBeNull();
    });

    it('never touches a sibling record of the same job', async () => {
      const user = await createUser('import-update-status-sibling-untouched@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-update-status-3',
        totalRecords: 2,
      });
      const target = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 1 });
      const sibling = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 2 });

      await repository.updateStatus(target.id, 'IGNORED', 'duplicate row, skipped');

      const siblingRow = await prisma.importRecord.findUniqueOrThrow({ where: { id: sibling.id } });
      expect(siblingRow.status).toBe('PENDING');
      expect(siblingRow.resolutionNote).toBeNull();
    });
  });

  describe('markProcessing — transitions a job to PROCESSING and stamps startedAt', () => {
    it('sets status to PROCESSING and persists the supplied startedAt', async () => {
      const user = await createUser('import-mark-processing@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-mark-processing-1',
        totalRecords: 3,
      });
      const startedAt = '2026-07-09T10:00:00.000Z';

      await repository.markProcessing(job.id, startedAt);

      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.status).toBe('PROCESSING');
      expect(row.startedAt?.toISOString()).toBe(startedAt);
    });

    it('does not touch processedRecords, unresolvedRecords or completedAt', async () => {
      const user = await createUser('import-mark-processing-untouched-fields@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-mark-processing-2',
        totalRecords: 3,
      });

      await repository.markProcessing(job.id, '2026-07-09T10:00:00.000Z');

      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.processedRecords).toBe(0);
      expect(row.unresolvedRecords).toBe(0);
      expect(row.completedAt).toBeNull();
    });
  });

  describe('finalize — stamps a terminal status, the record counters and completedAt', () => {
    it('persists status COMPLETED_WITH_ERRORS, processedRecords, unresolvedRecords and completedAt exactly as supplied', async () => {
      const user = await createUser('import-finalize-with-errors@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-finalize-1',
        totalRecords: 7,
      });
      await repository.markProcessing(job.id, '2026-07-09T10:00:00.000Z');
      const completedAt = '2026-07-09T10:05:00.000Z';

      await repository.finalize(job.id, {
        status: 'COMPLETED_WITH_ERRORS',
        processedRecords: 5,
        unresolvedRecords: 2,
        completedAt,
      });

      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.status).toBe('COMPLETED_WITH_ERRORS');
      expect(row.processedRecords).toBe(5);
      expect(row.unresolvedRecords).toBe(2);
      expect(row.completedAt?.toISOString()).toBe(completedAt);
    });

    it('supports the plain COMPLETED terminal status (no unresolved records left)', async () => {
      const user = await createUser('import-finalize-completed@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-finalize-2',
        totalRecords: 3,
      });
      await repository.markProcessing(job.id, '2026-07-09T10:00:00.000Z');
      const completedAt = '2026-07-09T10:02:00.000Z';

      await repository.finalize(job.id, {
        status: 'COMPLETED',
        processedRecords: 3,
        unresolvedRecords: 0,
        completedAt,
      });

      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.status).toBe('COMPLETED');
      expect(row.processedRecords).toBe(3);
      expect(row.unresolvedRecords).toBe(0);
      expect(row.completedAt?.toISOString()).toBe(completedAt);
    });

    it('does not affect startedAt (already stamped by markProcessing, untouched by finalize)', async () => {
      const user = await createUser('import-finalize-preserves-started-at@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-finalize-3',
        totalRecords: 1,
      });
      const startedAt = '2026-07-09T10:00:00.000Z';
      await repository.markProcessing(job.id, startedAt);

      await repository.finalize(job.id, {
        status: 'COMPLETED',
        processedRecords: 1,
        unresolvedRecords: 0,
        completedAt: '2026-07-09T10:01:00.000Z',
      });

      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.startedAt?.toISOString()).toBe(startedAt);
    });
  });
});

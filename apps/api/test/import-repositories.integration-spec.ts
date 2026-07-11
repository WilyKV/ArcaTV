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

  /**
   * ==========================================================================
   * T-b RELIABILITY FIX — createWithRecords: ATOMIC job + records creation
   * ==========================================================================
   * PRIORITY #1 (import reliability, ADR-0010) BUG being closed here.
   *
   * `CreateImportJobUseCase` used to persist the `ImportJob` and its
   * `ImportRecord` rows in TWO SEPARATE, NON-transactional repository calls
   * (`jobRepository.create(...)` THEN `recordRepository.createManyRaw(...)`).
   * If the second call failed AFTER the first committed, the job was left
   * ORPHANED (committed, 0 records, `fileChecksum` already persisted). The
   * checksum idempotence guard would then return that orphan on every
   * re-upload of the same file — permanently locking the user out of ever
   * importing it. This tranche makes the two writes ATOMIC.
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER:
   *
   * 1) Port change (application/ports/import-job-repository.port.ts) — new
   *    method on `ImportJobRepositoryPort`, reusing the EXISTING
   *    `CreateImportJobInput` shape already exported from that file:
   *
   *      createWithRecords(
   *        input: CreateImportJobInput,
   *        records: Array<{ rowNumber: number; rawPayload: unknown }>,
   *      ): Promise<ImportJobRecord>;
   *
   * 2) Implementation (infrastructure/prisma-import.repository.ts) — ONE Prisma
   *    interactive transaction; if the record insert throws, the job.create is
   *    rolled back with it, so NO row (and thus NO checksum) is persisted:
   *
   *      async createWithRecords(input, records) {
   *        return this.prisma.$transaction(async (tx) => {
   *          const job = await tx.importJob.create({ data: {
   *            userId: input.userId, status: input.status,
   *            sourceFormat: input.sourceFormat, fileName: input.fileName,
   *            fileChecksum: input.fileChecksum, totalRecords: input.totalRecords,
   *          }});
   *          if (records.length > 0) {
   *            await tx.importRecord.createMany({ data: records.map((r) => ({
   *              importJobId: job.id, rowNumber: r.rowNumber,
   *              rawPayload: r.rawPayload as Prisma.InputJsonValue, status: 'PENDING',
   *            }))});
   *          }
   *          return toImportJobRecord(job);
   *        });
   *      }
   *
   *    (Guarding on `records.length > 0` mirrors `createManyRaw`'s existing
   *    empty-array short-circuit — a zero-row archive still creates the job.)
   *
   * 3) `CreateImportJobUseCase` calls ONLY this method instead of `create` +
   *    `createManyRaw`; `CreateImportJobDeps` drops `recordRepository` and
   *    narrows `jobRepository` to `'findByChecksum' | 'createWithRecords'`.
   *    import.module.ts drops the `recordRepository: repository` property from
   *    the `CreateImportJobUseCase` factory. `createManyRaw` itself is KEPT
   *    (still on the port + still covered by its own describe block above) —
   *    it is simply no longer wired into the create flow.
   *
   * ROLLBACK TEST MECHANISM (chosen for robustness + faithfulness to the bug):
   * a record whose `rowNumber` exceeds Postgres `int4` range (2^31) makes the
   * `importRecord.createMany` step fail with a real DB error ("value out of
   * range for type integer") — i.e. it fails at the RECORD-INSERT step, AFTER
   * the job row was created inside the same transaction, exactly reproducing
   * the production failure mode. A second scenario forces the JOB-INSERT step
   * itself to fail (duplicate `@@unique([userId, fileChecksum])`) to prove the
   * pre-existing job stays intact. Both prove: a failure never leaves a job
   * without its records (nor the inverse), and `findByChecksum` finds nothing
   * afterwards, so re-upload is possible.
   * ==========================================================================
   */
  describe('createWithRecords — atomic ImportJob + ImportRecord creation (T-b reliability fix)', () => {
    it('creates the ImportJob AND all its ImportRecords in one shot, records defaulting to PENDING, and returns the mapped job', async () => {
      const user = await createUser('import-create-with-records-happy@bingelog.test');
      const rawPayloadRow1 = { fileTag: 'tracking-v2', columns: { series_name: 'Breaking Bad' } };
      const rawPayloadRow2 = { fileTag: 'tracking-v2', columns: { series_name: 'The Wire' } };
      const rawPayloadRow3 = { fileTag: 'tracking-v2', columns: { series_name: 'Fargo' } };

      const job = await repository.createWithRecords(
        {
          userId: user.id,
          status: 'PENDING',
          sourceFormat: 'v2-consolidated',
          fileName: 'export.zip',
          fileChecksum: 'checksum-create-with-records-happy',
          totalRecords: 3,
        },
        [
          { rowNumber: 1, rawPayload: rawPayloadRow1 },
          { rowNumber: 2, rawPayload: rawPayloadRow2 },
          { rowNumber: 3, rawPayload: rawPayloadRow3 },
        ],
      );

      // Returned job is fully mapped.
      expect(job.status).toBe('PENDING');
      expect(job.totalRecords).toBe(3);
      expect(job.fileChecksum).toBe('checksum-create-with-records-happy');

      // The job row really exists in DB.
      const jobRow = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(jobRow.userId).toBe(user.id);

      // All 3 records exist, linked to the job, PENDING, payloads round-trip.
      const records = await prisma.importRecord.findMany({
        where: { importJobId: job.id },
        orderBy: { rowNumber: 'asc' },
      });
      expect(records).toHaveLength(3);
      expect(records.map((record) => record.status)).toEqual(['PENDING', 'PENDING', 'PENDING']);
      expect(records.map((record) => record.rawPayload)).toEqual([rawPayloadRow1, rawPayloadRow2, rawPayloadRow3]);
      expect(records.map((record) => record.rowNumber)).toEqual([1, 2, 3]);
    });

    it('creates the job even when the archive yielded zero rows (empty records array, still atomic)', async () => {
      const user = await createUser('import-create-with-records-empty@bingelog.test');

      const job = await repository.createWithRecords(
        {
          userId: user.id,
          status: 'PENDING',
          sourceFormat: 'unknown',
          fileName: 'empty.zip',
          fileChecksum: 'checksum-create-with-records-empty',
          totalRecords: 0,
        },
        [],
      );

      await expect(prisma.importJob.count({ where: { id: job.id } })).resolves.toBe(1);
      await expect(prisma.importRecord.count({ where: { importJobId: job.id } })).resolves.toBe(0);
    });

    it('ROLLBACK: when the record insert fails inside the transaction, NO orphan job and NO records are left behind (the reliability bug)', async () => {
      const user = await createUser('import-create-with-records-rollback@bingelog.test');
      const checksum = 'checksum-create-with-records-rollback';
      // 2^31 overflows Postgres int4 (max 2^31 - 1) → the importRecord insert
      // fails with a real DB error, AFTER the importJob row was created inside
      // the same transaction. This is the exact production failure the fix
      // must survive: records failing AFTER the job row exists.
      const outOfRangeRowNumber = 2 ** 31;

      await expect(
        repository.createWithRecords(
          {
            userId: user.id,
            status: 'PENDING',
            sourceFormat: 'v2-consolidated',
            fileName: 'export.zip',
            fileChecksum: checksum,
            totalRecords: 2,
          },
          [
            { rowNumber: 1, rawPayload: { fileTag: 'tracking-v2', columns: {} } },
            { rowNumber: outOfRangeRowNumber, rawPayload: { fileTag: 'tracking-v2', columns: {} } },
          ],
        ),
      ).rejects.toThrow();

      // No orphan job carrying the checksum survived the rollback...
      await expect(
        prisma.importJob.count({ where: { userId: user.id, fileChecksum: checksum } }),
      ).resolves.toBe(0);
      // ...and no orphan records were left dangling for this user either.
      await expect(
        prisma.importRecord.count({ where: { importJob: { userId: user.id } } }),
      ).resolves.toBe(0);
    });

    it('ROLLBACK leaves findByChecksum empty, so re-uploading the SAME file later succeeds (fixes the permanent-lockout bug)', async () => {
      const user = await createUser('import-create-with-records-reupload@bingelog.test');
      const checksum = 'checksum-create-with-records-reupload';

      // First attempt fails mid-transaction (record insert overflows int4).
      await expect(
        repository.createWithRecords(
          {
            userId: user.id,
            status: 'PENDING',
            sourceFormat: 'v2-consolidated',
            fileName: 'export.zip',
            fileChecksum: checksum,
            totalRecords: 1,
          },
          [{ rowNumber: 2 ** 31, rawPayload: { fileTag: 'tracking-v2', columns: {} } }],
        ),
      ).rejects.toThrow();

      // The checksum was NEVER persisted — the idempotence guard finds nothing.
      await expect(repository.findByChecksum(user.id, checksum)).resolves.toBeNull();

      // Therefore the user can re-upload the exact same file and it works.
      const retried = await repository.createWithRecords(
        {
          userId: user.id,
          status: 'PENDING',
          sourceFormat: 'v2-consolidated',
          fileName: 'export.zip',
          fileChecksum: checksum,
          totalRecords: 1,
        },
        [{ rowNumber: 1, rawPayload: { fileTag: 'tracking-v2', columns: {} } }],
      );

      expect(retried.fileChecksum).toBe(checksum);
      await expect(repository.findByChecksum(user.id, checksum)).resolves.not.toBeNull();
      await expect(prisma.importRecord.count({ where: { importJobId: retried.id } })).resolves.toBe(1);
    });

    it('ROLLBACK: when the job insert itself violates the unique (userId, fileChecksum) constraint, the pre-existing job and its records are untouched and no new records leak in', async () => {
      const user = await createUser('import-create-with-records-dup-checksum@bingelog.test');
      const checksum = 'checksum-create-with-records-duplicate';
      const original = await repository.createWithRecords(
        {
          userId: user.id,
          status: 'COMPLETED',
          sourceFormat: 'v2-consolidated',
          fileName: 'first-upload.zip',
          fileChecksum: checksum,
          totalRecords: 1,
        },
        [{ rowNumber: 1, rawPayload: { fileTag: 'tracking-v2', columns: { series_name: 'Original' } } }],
      );

      await expect(
        repository.createWithRecords(
          {
            userId: user.id,
            status: 'PENDING',
            sourceFormat: 'v2-consolidated',
            fileName: 'second-upload-same-content.zip',
            fileChecksum: checksum,
            totalRecords: 3,
          },
          [
            { rowNumber: 1, rawPayload: { fileTag: 'tracking-v2', columns: { series_name: 'Dup A' } } },
            { rowNumber: 2, rawPayload: { fileTag: 'tracking-v2', columns: { series_name: 'Dup B' } } },
            { rowNumber: 3, rawPayload: { fileTag: 'tracking-v2', columns: { series_name: 'Dup C' } } },
          ],
        ),
      ).rejects.toThrow();

      // Exactly one job for the checksum, and only the original's single
      // record survived — the failed call's 3 records never leaked in.
      await expect(
        prisma.importJob.count({ where: { userId: user.id, fileChecksum: checksum } }),
      ).resolves.toBe(1);
      await expect(prisma.importRecord.count({ where: { importJobId: original.id } })).resolves.toBe(1);
      await expect(
        prisma.importRecord.count({ where: { importJob: { userId: user.id } } }),
      ).resolves.toBe(1);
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

    /**
     * ========================================================================
     * Feature B (T-h1) — ADDITIVE `resolutionNote` on `ImportRecordRow`
     * ========================================================================
     * NOTE FOR THE GREEN-PHASE DEVELOPER:
     *
     * 1) Port (application/ports/import-record-repository.port.ts) — add ONE
     *    field to `ImportRecordRow` (purely additive; `ProcessImportJobUseCase`
     *    does not read it, so nothing else changes):
     *
     *      export interface ImportRecordRow {
     *        id: string;
     *        rowNumber: number | null;
     *        rawPayload: unknown;
     *        createdAt: string;
     *        resolutionNote: string | null;   // <-- ADD
     *      }
     *
     * 2) Implementation (infrastructure/prisma-import.repository.ts) — map the
     *    already-selected column in `findByJobAndStatus`'s `rows.map(...)`:
     *
     *        resolutionNote: row.resolutionNote,
     *
     * 3) One-line additive fixture fix REQUIRED to keep the ALREADY-GREEN
     *    process-import-job.use-case.spec.ts compiling once the field is added:
     *    add `resolutionNote: null` to that file's `buildRecordRow()` object
     *    literal (it builds a full `ImportRecordRow`). That spec never reads
     *    the field, so `null` is the correct inert default.
     * ========================================================================
     */
    it('maps resolutionNote onto ImportRecordRow (the persisted note round-trips)', async () => {
      const user = await createUser('import-status-resolution-note@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'COMPLETED_WITH_ERRORS',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-status-resolution-note',
        totalRecords: 2,
      });
      await createRecordWithStatus(job.id, 'UNRESOLVED', {
        rowNumber: 1,
        resolutionNote: 'No TMDB match for tvdbId 9999',
      });

      const [row] = await repository.findByJobAndStatus(job.id, 'UNRESOLVED');

      expect(row?.resolutionNote).toBe('No TMDB match for tvdbId 9999');
    });

    it('maps a null resolutionNote when the record has none', async () => {
      const user = await createUser('import-status-resolution-note-null@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-status-resolution-note-null',
        totalRecords: 1,
      });
      await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 1 });

      const [row] = await repository.findByJobAndStatus(job.id, 'PENDING');

      expect(row?.resolutionNote).toBeNull();
    });
  });

  /**
   * ==========================================================================
   * T-f2 ADDENDUM — "Préconditions de fiabilité (repository layer)" —
   * pagination keyset pour findByJobAndStatus + balayage cross-user
   * findAllRunnable
   * ==========================================================================
   * `findByJobAndStatus(jobId, 'PENDING')` currently returns the WHOLE
   * unbounded result set — fine for a small import, but a large TV Time
   * export can have tens of thousands of PENDING rows for one job. Loading
   * them all into memory in one query is the reliability gap this tranche
   * closes: an optional `options` param adds bounded, cursor-based
   * ("keyset") pagination, ordered by `id ASC` (the PK is already a UUIDv7 —
   * monotonically increasing by creation order — so ordering by `id` is both
   * stable AND chronological, no separate `ORDER BY createdAt` needed).
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER:
   *
   * 1) Port change (application/ports/import-record-repository.port.ts):
   *
   *      findByJobAndStatus(
   *        jobId: string,
   *        status: ImportRecordStatus,
   *        options?: { afterId?: string; take: number },
   *      ): Promise<ImportRecordRow[]>;
   *
   *    `options` itself is optional (omitting it entirely preserves the
   *    CURRENT unbounded behavior — retro-compat, see the "no options" test
   *    below); but once `options` is supplied, `take` is REQUIRED inside it
   *    (`afterId` alone, with no `take`, is deliberately not a valid shape —
   *    an unbounded cursor query defeats the whole point of this tranche).
   *
   * 2) Implementation (infrastructure/prisma-import.repository.ts):
   *
   *      async findByJobAndStatus(
   *        jobId: string,
   *        status: ImportRecordStatus,
   *        options?: { afterId?: string; take: number },
   *      ): Promise<ImportRecordRow[]> {
   *        const rows = await this.prisma.importRecord.findMany({
   *          where: {
   *            importJobId: jobId,
   *            status,
   *            ...(options?.afterId !== undefined ? { id: { gt: options.afterId } } : {}),
   *          },
   *          orderBy: { id: 'asc' },
   *          ...(options !== undefined ? { take: options.take } : {}),
   *        });
   *        return rows.map((row) => ({
   *          id: row.id,
   *          rowNumber: row.rowNumber,
   *          rawPayload: row.rawPayload,
   *          createdAt: row.createdAt.toISOString(),
   *        }));
   *      }
   *
   *    Note the `orderBy: { id: 'asc' }` MUST be added unconditionally (even
   *    on the no-`options` / retro-compat path) — a keyset cursor is only
   *    meaningful against a stable, deterministic order; without it, chained
   *    `afterId` calls would not reliably walk the full result set.
   *
   * 3) `findAllRunnable` (NEW method on `ImportJobRepositoryPort`) — an
   *    internal BOOT-TIME sweep, not an HTTP route:
   *
   *      findAllRunnable(): Promise<Array<{ id: string; userId: string }>>;
   *
   *      async findAllRunnable(): Promise<Array<{ id: string; userId: string }>> {
   *        return this.prisma.importJob.findMany({
   *          where: { status: { in: ['PENDING', 'PROCESSING'] } },
   *          select: { id: true, userId: true },
   *        });
   *      }
   *
   *    ADR-0009 EXCEPTION (documented here deliberately, not silently): every
   *    other method on `ImportJobRepositoryPort`/`ImportRecordRepositoryPort`
   *    is scoped by `userId` (via `@CurrentUser()` one layer up) because it
   *    backs an HTTP route directly reachable by a request. `findAllRunnable`
   *    is different — it is called ONLY from the process's own boot/resume
   *    logic (a later tranche, not this one), to find every job left
   *    mid-flight across ALL users after a crash/restart, so each can be
   *    re-enqueued. It is NEVER wired to an HTTP controller, and the
   *    `userId` it returns per row is immediately re-threaded back into the
   *    normal, `userId`-scoped `execute()` path for that specific job before
   *    any further repository call is made — so IDOR/BOLA isolation is still
   *    upheld end-to-end, just not by this one bootstrap query itself. Do
   *    NOT add a `userId` parameter to this method — a per-user boot sweep
   *    would defeat its entire purpose (finding EVERY stuck job, not one
   *    user's).
   * ==========================================================================
   */
  describe('findByJobAndStatus — keyset pagination (afterId/take)', () => {
    it('walks 2500 PENDING records across 3 pages of take:1000 (1000/1000/500), strictly ordered by id ascending, with no duplicates and no gaps', async () => {
      const user = await createUser('import-keyset-pagination-3-pages@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-keyset-3-pages',
        totalRecords: 2500,
      });
      await prisma.importRecord.createMany({
        data: Array.from({ length: 2500 }, (_unused, index) => ({
          importJobId: job.id,
          rowNumber: index + 1,
          rawPayload: { fileTag: 'tracking-v2', columns: {} },
          status: 'PENDING' as const,
        })),
      });

      const pages: string[][] = [];
      // `afterId` is genuinely absent (not merely `undefined`-valued) on the
      // first iteration — `exactOptionalPropertyTypes` (tsconfig.base.json)
      // means the `{ afterId?: string; take: number }` options object must
      // OMIT the key entirely rather than set it to `undefined`, hence the
      // conditional-spread construction below instead of `{ afterId, take }`.
      let afterId: string | undefined;
      for (let guard = 0; guard < 10; guard += 1) {
        const options = afterId === undefined ? { take: 1000 } : { afterId, take: 1000 };
        const page = await repository.findByJobAndStatus(job.id, 'PENDING', options);
        if (page.length === 0) {
          break;
        }
        pages.push(page.map((row) => row.id));
        afterId = page[page.length - 1]?.id;
      }

      expect(pages.map((page) => page.length)).toEqual([1000, 1000, 500]);
      const allIds = pages.flat();
      expect(new Set(allIds).size).toBe(2500);
      expect(allIds).toHaveLength(2500);
      // Ordering must be strictly increasing WITHIN each page AND across
      // page boundaries (last id of page N < first id of page N+1) — this is
      // what makes the `afterId` cursor a valid resumption point at all.
      for (let i = 1; i < allIds.length; i += 1) {
        const previous = allIds[i - 1];
        const current = allIds[i];
        expect(previous === undefined || current === undefined ? false : previous < current).toBe(true);
      }
    });

    it('a record marked RESOLVED between two page fetches does not reappear in a later page (keyset cursor is anchored by id, not by a shifting result-set position)', async () => {
      const user = await createUser('import-keyset-resolved-between-pages@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-keyset-resolved-between-pages',
        totalRecords: 6,
      });
      const records = [];
      for (let i = 0; i < 6; i += 1) {
        records.push(await createRecordWithStatus(job.id, 'PENDING', { rowNumber: i + 1 }));
      }
      const [r1, r2, r3, , , r6] = records;
      if (r1 === undefined || r2 === undefined || r3 === undefined || r6 === undefined) {
        throw new Error('fixture invariant: expected exactly 6 records');
      }

      const firstPage = await repository.findByJobAndStatus(job.id, 'PENDING', { take: 3 });
      expect(firstPage.map((row) => row.id)).toEqual([r1.id, r2.id, r3.id]);
      // Simulate resolution happening between page fetches (as a real
      // resumable pipeline would do while processing page 1's rows).
      await repository.updateStatus(r1.id, 'RESOLVED', null);
      await repository.updateStatus(r2.id, 'RESOLVED', null);

      const lastOfFirstPage = firstPage[firstPage.length - 1]?.id;
      if (lastOfFirstPage === undefined) {
        throw new Error('fixture invariant: expected the first page to contain at least one row');
      }
      const secondPage = await repository.findByJobAndStatus(job.id, 'PENDING', {
        afterId: lastOfFirstPage,
        take: 3,
      });

      // Neither r1 nor r2 (now RESOLVED) reappear, and the second page picks
      // up exactly where the cursor left off — no row skipped, none doubled.
      expect(secondPage.map((row) => row.id)).toEqual(records.slice(3).map((row) => row.id));
      expect(secondPage.map((row) => row.id)).not.toContain(r1.id);
      expect(secondPage.map((row) => row.id)).not.toContain(r2.id);
      expect(secondPage.map((row) => row.id)).toContain(r6.id);
    });

    it('records still PENDING with an id at or below the cursor are NOT refetched', async () => {
      const user = await createUser('import-keyset-below-cursor-not-refetched@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-keyset-below-cursor',
        totalRecords: 4,
      });
      const r1 = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 1 });
      const r2 = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 2 });
      const r3 = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 3 });
      const r4 = await createRecordWithStatus(job.id, 'PENDING', { rowNumber: 4 });

      const page = await repository.findByJobAndStatus(job.id, 'PENDING', { afterId: r2.id, take: 10 });

      expect(page.map((row) => row.id)).toEqual([r3.id, r4.id]);
      expect(page.map((row) => row.id)).not.toContain(r1.id);
      expect(page.map((row) => row.id)).not.toContain(r2.id);
    });

    it('called WITHOUT options returns every matching record, unbounded (retro-compatible with the pre-T-f2 behavior)', async () => {
      const user = await createUser('import-keyset-retro-compat-no-options@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-keyset-retro-compat',
        totalRecords: 5,
      });
      const created = [];
      for (let i = 0; i < 5; i += 1) {
        created.push(await createRecordWithStatus(job.id, 'PENDING', { rowNumber: i + 1 }));
      }

      const all = await repository.findByJobAndStatus(job.id, 'PENDING');

      expect(all.map((row) => row.id).sort()).toEqual(created.map((row) => row.id).sort());
    });
  });

  describe('findAllRunnable — internal cross-user boot sweep (NOT scoped by userId — documented ADR-0009 exception)', () => {
    it('returns only jobs in PENDING or PROCESSING, across ALL users, excluding COMPLETED/COMPLETED_WITH_ERRORS/FAILED', async () => {
      const userA = await createUser('import-runnable-user-a@bingelog.test');
      const userB = await createUser('import-runnable-user-b@bingelog.test');
      const pendingA = await repository.create({
        userId: userA.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'pending-a.zip',
        fileChecksum: 'checksum-runnable-pending-a',
        totalRecords: 1,
      });
      const processingA = await repository.create({
        userId: userA.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'processing-a.zip',
        fileChecksum: 'checksum-runnable-processing-a',
        totalRecords: 1,
      });
      await repository.markProcessing(processingA.id, '2026-07-09T10:00:00.000Z');
      const completedA = await repository.create({
        userId: userA.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'completed-a.zip',
        fileChecksum: 'checksum-runnable-completed-a',
        totalRecords: 1,
      });
      await repository.finalize(completedA.id, {
        status: 'COMPLETED',
        processedRecords: 1,
        unresolvedRecords: 0,
        completedAt: '2026-07-09T10:05:00.000Z',
      });
      const pendingB = await repository.create({
        userId: userB.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'pending-b.zip',
        fileChecksum: 'checksum-runnable-pending-b',
        totalRecords: 1,
      });
      const failedB = await repository.create({
        userId: userB.id,
        status: 'FAILED',
        sourceFormat: 'v2-consolidated',
        fileName: 'failed-b.zip',
        fileChecksum: 'checksum-runnable-failed-b',
        totalRecords: 1,
      });

      const runnable = await repository.findAllRunnable();

      // NOTE: this spec file shares one Postgres container with no
      // truncation between tests (this file's own convention, see the
      // top-of-file NOTE) — by the time this test runs, PENDING/PROCESSING
      // fixture rows from many earlier describe blocks (create,
      // findByChecksum, findById, findAllByUser, createManyRaw,
      // findByJobAndStatus...) are still present. Asserting global equality
      // on the full `runnable` set would make this test flaky/coupled to
      // every other describe block's fixtures. Instead, assert by
      // membership/absence on THIS test's own, uniquely-checksummed jobs —
      // that alone is enough to pin down findAllRunnable's contract
      // (PENDING+PROCESSING included, all users, COMPLETED/FAILED excluded,
      // minimal { id, userId } projection).
      const pendingARow = runnable.find((job) => job.id === pendingA.id);
      const processingARow = runnable.find((job) => job.id === processingA.id);
      const pendingBRow = runnable.find((job) => job.id === pendingB.id);
      // `toEqual` (not `toContainEqual`/`toMatchObject`) on each found row
      // also pins down the minimal projection: it fails if the row carries
      // any extra field (e.g. status, rawPayload) beyond { id, userId }.
      expect(pendingARow).toEqual({ id: pendingA.id, userId: userA.id });
      expect(processingARow).toEqual({ id: processingA.id, userId: userA.id });
      expect(pendingBRow).toEqual({ id: pendingB.id, userId: userB.id });

      const runnableIds = runnable.map((job) => job.id);
      expect(runnableIds).not.toContain(completedA.id);
      expect(runnableIds).not.toContain(failedB.id);
    });

    it('returns the minimal projection { id, userId } — no other ImportJob fields', async () => {
      const user = await createUser('import-runnable-projection@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'projection.zip',
        fileChecksum: 'checksum-runnable-projection',
        totalRecords: 1,
      });

      const runnable = await repository.findAllRunnable();

      const row = runnable.find((entry) => entry.id === job.id);
      expect(row).toEqual({ id: job.id, userId: user.id });
    });

    it('is a cross-user sweep — jobs from MULTIPLE different users are all returned together, unlike every other scoped method on this port', async () => {
      const userA = await createUser('import-runnable-cross-user-a@bingelog.test');
      const userB = await createUser('import-runnable-cross-user-b@bingelog.test');
      const jobA = await repository.create({
        userId: userA.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'cross-a.zip',
        fileChecksum: 'checksum-runnable-cross-a',
        totalRecords: 1,
      });
      const jobB = await repository.create({
        userId: userB.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'cross-b.zip',
        fileChecksum: 'checksum-runnable-cross-b',
        totalRecords: 1,
      });

      const runnable = await repository.findAllRunnable();
      const userIdsPresent = new Set(runnable.filter((job) => job.id === jobA.id || job.id === jobB.id).map((job) => job.userId));

      expect(userIdsPresent).toEqual(new Set([userA.id, userB.id]));
    });

    it('a job that reaches COMPLETED is no longer present in the runnable set on a subsequent call', async () => {
      // NOTE: this test does NOT assert `findAllRunnable()` returns `[]` —
      // this spec file's tests share one Postgres container with no
      // truncation between them (this file's own convention, see the
      // top-of-file NOTE), so by the time this test runs, PENDING/PROCESSING
      // fixture rows from earlier tests in this file are still present. The
      // meaningful, isolation-safe assertion is that THIS test's own job
      // — once finalized to COMPLETED — is absent from the result.
      const user = await createUser('import-runnable-excludes-completed@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'to-complete.zip',
        fileChecksum: 'checksum-runnable-excludes-completed',
        totalRecords: 1,
      });
      await repository.finalize(job.id, {
        status: 'COMPLETED',
        processedRecords: 1,
        unresolvedRecords: 0,
        completedAt: '2026-07-09T10:05:00.000Z',
      });

      const runnable = await repository.findAllRunnable();

      expect(runnable.find((entry) => entry.id === job.id)).toBeUndefined();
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

  /**
   * ==========================================================================
   * T-f1 ADDENDUM — "Préconditions de fiabilité (repository layer)" —
   * markProcessing devient conditionnel (guard anti-double-worker)
   * ==========================================================================
   * Before the async pipeline is wired (later tranches), MULTIPLE workers
   * could race to pick up the SAME PENDING job. `markProcessing` must stop
   * being a blind unconditional `UPDATE` and become a CONDITIONAL one: only
   * the worker that actually wins the PENDING→PROCESSING transition should
   * proceed — every other racer must be told "no, back off".
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER:
   *
   * 1) Port change (application/ports/import-job-repository.port.ts):
   *
   *      markProcessing(jobId: string, startedAt: string): Promise<boolean>;
   *
   *    (was `Promise<void>`.) `true` = this call won the transition (the row
   *    was PENDING and is now PROCESSING with the supplied `startedAt`).
   *    `false` = the row was NOT PENDING (already PROCESSING/terminal) — the
   *    call is a no-op, `startedAt`/`status` are left completely untouched.
   *
   * 2) Implementation (infrastructure/prisma-import.repository.ts):
   *
   *      async markProcessing(jobId: string, startedAt: string): Promise<boolean> {
   *        const { count } = await this.prisma.importJob.updateMany({
   *          where: { id: jobId, status: 'PENDING' },
   *          data: { status: 'PROCESSING', startedAt: new Date(startedAt) },
   *        });
   *        return count === 1;
   *      }
   *
   *    `updateMany` (not `update`) is the whole point: `update`'s `where`
   *    only takes unique fields (`id` alone) and throws `P2025` if the row
   *    doesn't match, it CANNOT also filter by `status` in the same
   *    conditional way. `updateMany`'s `where` accepts the compound
   *    `{ id, status: 'PENDING' }` filter and reports back how many rows it
   *    actually touched (0 or 1, since `id` is a PK) — that count IS the
   *    "did I win the race" signal.
   *
   * 3) `ProcessImportJobUseCase` (process-import-job.use-case.ts:124) currently
   *    awaits `markProcessing` and discards the result (fire-and-forget) —
   *    this tranche does NOT require wiring the boolean into the use-case's
   *    control flow (that belongs to the later async-pipeline tranche that
   *    actually introduces concurrent workers). This spec only pins down the
   *    REPOSITORY's own contract. `process-import-job.use-case.spec.ts`'s
   *    `markProcessing` mock was pre-adapted (`Promise.resolve(true)`) so it
   *    keeps type-checking once the port widens — no other change needed
   *    there.
   *
   * No migration needed — `ImportStatus` already has PENDING/PROCESSING in
   * its enum (schema.prisma), and `startedAt` already exists as a nullable
   * column.
   * ==========================================================================
   */
  describe('markProcessing — transitions a job to PROCESSING and stamps startedAt (conditional on PENDING)', () => {
    it('sets status to PROCESSING, persists the supplied startedAt, and returns true (won the transition)', async () => {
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

      const won = await repository.markProcessing(job.id, startedAt);

      expect(won).toBe(true);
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

    it('returns false and does NOT overwrite startedAt when the job is already PROCESSING (concurrent-worker guard)', async () => {
      const user = await createUser('import-mark-processing-already-processing@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-mark-processing-race',
        totalRecords: 3,
      });
      const firstStartedAt = '2026-07-09T10:00:00.000Z';
      const secondStartedAt = '2026-07-09T11:30:00.000Z';
      const firstWon = await repository.markProcessing(job.id, firstStartedAt);
      expect(firstWon).toBe(true);

      const secondWon = await repository.markProcessing(job.id, secondStartedAt);

      expect(secondWon).toBe(false);
      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.status).toBe('PROCESSING');
      // The SECOND call's startedAt must never win — the row keeps the
      // FIRST caller's timestamp, proving the guard is a true no-op on loss,
      // not a last-write-wins overwrite.
      expect(row.startedAt?.toISOString()).toBe(firstStartedAt);
    });

    it('returns false and does not resurrect a job already in a terminal status (e.g. COMPLETED)', async () => {
      const user = await createUser('import-mark-processing-terminal@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-mark-processing-terminal',
        totalRecords: 1,
      });
      await repository.finalize(job.id, {
        status: 'COMPLETED',
        processedRecords: 1,
        unresolvedRecords: 0,
        completedAt: '2026-07-09T10:05:00.000Z',
      });

      const won = await repository.markProcessing(job.id, '2026-07-09T12:00:00.000Z');

      expect(won).toBe(false);
      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.status).toBe('COMPLETED');
      expect(row.startedAt).toBeNull();
    });
  });

  /**
   * ==========================================================================
   * T-f1 — refreshCounters (NEW): recompute processedRecords/unresolvedRecords
   * from the ImportRecord rows themselves and persist them on the job
   * ==========================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER:
   *
   * 1) Port change (application/ports/import-job-repository.port.ts) — new
   *    method on `ImportJobRepositoryPort`:
   *
   *      refreshCounters(jobId: string): Promise<{ processedRecords: number; unresolvedRecords: number }>;
   *
   * 2) Implementation (infrastructure/prisma-import.repository.ts):
   *
   *      async refreshCounters(jobId: string): Promise<{ processedRecords: number; unresolvedRecords: number }> {
   *        const [processedRecords, unresolvedRecords] = await Promise.all([
   *          this.prisma.importRecord.count({ where: { importJobId: jobId, status: 'RESOLVED' } }),
   *          this.prisma.importRecord.count({ where: { importJobId: jobId, status: 'UNRESOLVED' } }),
   *        ]);
   *        await this.prisma.importJob.update({
   *          where: { id: jobId },
   *          data: { processedRecords, unresolvedRecords },
   *        });
   *        return { processedRecords, unresolvedRecords };
   *      }
   *
   *    `PENDING` and `IGNORED` records are DELIBERATELY excluded from both
   *    counts — `processedRecords` tracks rows that reached a terminal
   *    "handled" outcome (RESOLVED), `unresolvedRecords` tracks rows that
   *    reached a terminal "needs manual attention" outcome (UNRESOLVED).
   *    `PENDING` means "not processed yet" (would inflate `processedRecords`
   *    if counted) and `IGNORED` means "deliberately skipped, not an error"
   *    (would inflate `unresolvedRecords` if counted) — neither belongs in
   *    either bucket. This mirrors `finalize`'s existing `processedRecords`/
   *    `unresolvedRecords` input shape (same two field names), just computed
   *    from the DB instead of supplied by the caller — this is what lets a
   *    resumable pipeline recompute accurate counters after a crash/restart
   *    without the caller having kept its own running tally in memory.
   *
   * 3) Scoped ONLY by `jobId` — same isolation contract as
   *    `findByJobAndStatus` (the job was already resolved for the current
   *    user one layer up).
   * ==========================================================================
   */
  describe('refreshCounters — recomputes processedRecords/unresolvedRecords from ImportRecord rows and persists them', () => {
    it('counts RESOLVED as processedRecords and UNRESOLVED as unresolvedRecords, excluding IGNORED and PENDING, and returns them', async () => {
      const user = await createUser('import-refresh-counters-mixed@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-refresh-counters-mixed',
        totalRecords: 10,
      });
      for (let i = 0; i < 3; i += 1) {
        await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: i + 1 });
      }
      for (let i = 0; i < 2; i += 1) {
        await createRecordWithStatus(job.id, 'UNRESOLVED', { rowNumber: i + 10 });
      }
      await createRecordWithStatus(job.id, 'IGNORED', { rowNumber: 20 });
      for (let i = 0; i < 4; i += 1) {
        await createRecordWithStatus(job.id, 'PENDING', { rowNumber: i + 30 });
      }

      const counters = await repository.refreshCounters(job.id);

      expect(counters).toEqual({ processedRecords: 3, unresolvedRecords: 2 });
    });

    it('persists the computed counters onto the ImportJob row (processedRecords, unresolvedRecords columns)', async () => {
      const user = await createUser('import-refresh-counters-persist@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-refresh-counters-persist',
        totalRecords: 5,
      });
      await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: 1 });
      await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: 2 });
      await createRecordWithStatus(job.id, 'UNRESOLVED', { rowNumber: 3 });

      await repository.refreshCounters(job.id);

      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.processedRecords).toBe(2);
      expect(row.unresolvedRecords).toBe(1);
    });

    it('returns zero counts for a job with no RESOLVED/UNRESOLVED records at all', async () => {
      const user = await createUser('import-refresh-counters-empty@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-refresh-counters-empty',
        totalRecords: 0,
      });

      const counters = await repository.refreshCounters(job.id);

      expect(counters).toEqual({ processedRecords: 0, unresolvedRecords: 0 });
      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.processedRecords).toBe(0);
      expect(row.unresolvedRecords).toBe(0);
    });

    it('is idempotent — calling refreshCounters twice in a row yields the exact same stable result (no double counting)', async () => {
      const user = await createUser('import-refresh-counters-idempotent@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-refresh-counters-idempotent',
        totalRecords: 3,
      });
      await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: 1 });
      await createRecordWithStatus(job.id, 'UNRESOLVED', { rowNumber: 2 });

      const first = await repository.refreshCounters(job.id);
      const second = await repository.refreshCounters(job.id);

      expect(second).toEqual(first);
      expect(second).toEqual({ processedRecords: 1, unresolvedRecords: 1 });
    });

    it("does not leak a sibling job's record counts into this job's refreshCounters result (scoped by jobId)", async () => {
      const user = await createUser('import-refresh-counters-isolation@bingelog.test');
      const jobA = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'a.zip',
        fileChecksum: 'checksum-refresh-counters-isolation-a',
        totalRecords: 1,
      });
      const jobB = await repository.create({
        userId: user.id,
        status: 'PROCESSING',
        sourceFormat: 'v2-consolidated',
        fileName: 'b.zip',
        fileChecksum: 'checksum-refresh-counters-isolation-b',
        totalRecords: 5,
      });
      await createRecordWithStatus(jobA.id, 'RESOLVED', { rowNumber: 1 });
      for (let i = 0; i < 5; i += 1) {
        await createRecordWithStatus(jobB.id, 'RESOLVED', { rowNumber: i + 1 });
      }

      const countersA = await repository.refreshCounters(jobA.id);

      expect(countersA).toEqual({ processedRecords: 1, unresolvedRecords: 0 });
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

  /**
   * ==========================================================================
   * Feature B (T-h2, RETENTER) — two NEW repository methods
   * ==========================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER:
   *
   * 1) ImportRecordRepositoryPort (import-record-repository.port.ts):
   *      resetUnresolvedToPending(jobId: string): Promise<number>;
   *
   *      async resetUnresolvedToPending(jobId: string): Promise<number> {
   *        const { count } = await this.prisma.importRecord.updateMany({
   *          where: { importJobId: jobId, status: 'UNRESOLVED' },
   *          data: { status: 'PENDING', resolutionNote: null },
   *        });
   *        return count;
   *      }
   *
   *    Scoped ONLY by jobId (same contract as findByJobAndStatus). Clears
   *    resolutionNote so a re-run starts from a clean slate; returns the count
   *    so the caller can decide whether to re-enqueue (0 -> idempotent no-op).
   *
   * 2) ImportJobRepositoryPort (import-job-repository.port.ts):
   *      markPending(jobId: string): Promise<void>;
   *
   *      async markPending(jobId: string): Promise<void> {
   *        await this.prisma.importJob.update({
   *          where: { id: jobId },
   *          data: { status: 'PENDING', completedAt: null },
   *        });
   *      }
   *
   *    Unlike markProcessing this is UNCONDITIONAL (no PENDING-only guard) —
   *    the RetryUnresolvedRecordsUseCase has already rejected PENDING/PROCESSING
   *    jobs (409) before calling it, so it only ever runs against a terminal
   *    job (COMPLETED / COMPLETED_WITH_ERRORS / FAILED). Clears completedAt so
   *    the re-processed job's terminal timestamp is re-stamped from scratch.
   * ==========================================================================
   */
  describe('resetUnresolvedToPending — flips UNRESOLVED records back to PENDING and clears their note', () => {
    it('resets ONLY the UNRESOLVED records to PENDING (clearing resolutionNote) and returns their count', async () => {
      const user = await createUser('import-reset-unresolved-mixed@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'COMPLETED_WITH_ERRORS',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-reset-unresolved-mixed',
        totalRecords: 6,
      });
      const u1 = await createRecordWithStatus(job.id, 'UNRESOLVED', { rowNumber: 1, resolutionNote: 'no match' });
      const u2 = await createRecordWithStatus(job.id, 'UNRESOLVED', { rowNumber: 2, resolutionNote: 'ambiguous' });
      const u3 = await createRecordWithStatus(job.id, 'UNRESOLVED', { rowNumber: 3, resolutionNote: 'no episode' });
      const resolved = await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: 4 });
      const ignored = await createRecordWithStatus(job.id, 'IGNORED', { rowNumber: 5 });

      const count = await repository.resetUnresolvedToPending(job.id);

      expect(count).toBe(3);
      const rows = await prisma.importRecord.findMany({
        where: { id: { in: [u1.id, u2.id, u3.id, resolved.id, ignored.id] } },
      });
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const id of [u1.id, u2.id, u3.id]) {
        expect(byId.get(id)?.status).toBe('PENDING');
        expect(byId.get(id)?.resolutionNote).toBeNull();
      }
      // RESOLVED / IGNORED siblings are untouched.
      expect(byId.get(resolved.id)?.status).toBe('RESOLVED');
      expect(byId.get(ignored.id)?.status).toBe('IGNORED');
    });

    it('returns 0 and changes nothing when the job has no UNRESOLVED records (idempotent no-op)', async () => {
      const user = await createUser('import-reset-unresolved-none@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'COMPLETED',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-reset-unresolved-none',
        totalRecords: 2,
      });
      await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: 1 });
      await createRecordWithStatus(job.id, 'RESOLVED', { rowNumber: 2 });

      const count = await repository.resetUnresolvedToPending(job.id);

      expect(count).toBe(0);
      const resolvedCount = await prisma.importRecord.count({
        where: { importJobId: job.id, status: 'RESOLVED' },
      });
      expect(resolvedCount).toBe(2);
    });

    it('does not touch UNRESOLVED records belonging to a DIFFERENT job (scoped by jobId)', async () => {
      const user = await createUser('import-reset-unresolved-other-job@bingelog.test');
      const jobA = await repository.create({
        userId: user.id,
        status: 'COMPLETED_WITH_ERRORS',
        sourceFormat: 'v2-consolidated',
        fileName: 'a.zip',
        fileChecksum: 'checksum-reset-unresolved-job-a',
        totalRecords: 1,
      });
      const jobB = await repository.create({
        userId: user.id,
        status: 'COMPLETED_WITH_ERRORS',
        sourceFormat: 'v2-consolidated',
        fileName: 'b.zip',
        fileChecksum: 'checksum-reset-unresolved-job-b',
        totalRecords: 1,
      });
      await createRecordWithStatus(jobA.id, 'UNRESOLVED', { rowNumber: 1 });
      const bRecord = await createRecordWithStatus(jobB.id, 'UNRESOLVED', { rowNumber: 1 });

      const count = await repository.resetUnresolvedToPending(jobA.id);

      expect(count).toBe(1);
      const bRow = await prisma.importRecord.findUniqueOrThrow({ where: { id: bRecord.id } });
      expect(bRow.status).toBe('UNRESOLVED');
    });
  });

  describe('markPending — unconditionally returns a job to PENDING and clears completedAt', () => {
    it('sets status to PENDING and nulls completedAt on a COMPLETED_WITH_ERRORS job', async () => {
      const user = await createUser('import-mark-pending-with-errors@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-mark-pending-1',
        totalRecords: 3,
      });
      await repository.markProcessing(job.id, '2026-07-09T10:00:00.000Z');
      await repository.finalize(job.id, {
        status: 'COMPLETED_WITH_ERRORS',
        processedRecords: 2,
        unresolvedRecords: 1,
        completedAt: '2026-07-09T10:05:00.000Z',
      });

      await repository.markPending(job.id);

      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.status).toBe('PENDING');
      expect(row.completedAt).toBeNull();
    });

    it('does not touch startedAt or the record counters (only status + completedAt)', async () => {
      const user = await createUser('import-mark-pending-untouched@bingelog.test');
      const job = await repository.create({
        userId: user.id,
        status: 'PENDING',
        sourceFormat: 'v2-consolidated',
        fileName: 'export.zip',
        fileChecksum: 'checksum-mark-pending-2',
        totalRecords: 3,
      });
      const startedAt = '2026-07-09T10:00:00.000Z';
      await repository.markProcessing(job.id, startedAt);
      await repository.finalize(job.id, {
        status: 'COMPLETED_WITH_ERRORS',
        processedRecords: 2,
        unresolvedRecords: 1,
        completedAt: '2026-07-09T10:05:00.000Z',
      });

      await repository.markPending(job.id);

      const row = await prisma.importJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.startedAt?.toISOString()).toBe(startedAt);
      expect(row.processedRecords).toBe(2);
      expect(row.unresolvedRecords).toBe(1);
    });
  });
});

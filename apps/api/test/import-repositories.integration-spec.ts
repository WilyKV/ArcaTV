import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';

import { PrismaImportRepository } from '../src/import/infrastructure/prisma-import.repository.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';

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

    it('defaults every inserted ImportRecord to resolved: false', async () => {
      const user = await createUser('import-records-resolved@bingelog.test');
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
      expect(record.resolved).toBe(false);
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
});

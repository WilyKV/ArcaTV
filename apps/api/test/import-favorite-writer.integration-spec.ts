import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';

// T-d3 (RED): neither of these two modules exists yet — see the NOTE block
// below. Importing them here is intentional: until the Green-phase developer
// creates both files, this whole spec file fails to type-check (ts-jest
// surfaces that as every test in the file failing), which is the expected
// Red state for a not-yet-written contract (same convention as
// `apps/api/test/import-repositories.integration-spec.ts`'s
// `ImportRecordStatus` import).
import { IMPORT_FAVORITE_WRITER } from '../src/import/application/ports/import-favorite-writer.port.js';
import { PrismaImportFavoriteWriterRepository } from '../src/import/infrastructure/prisma-import-favorite-writer.repository.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-d3 (import writers: favorite
 * série)
 * ============================================================================
 * Real Postgres, real repository, no mocks — same disposable-container
 * pattern as `apps/api/test/import-watch-writer.integration-spec.ts`: one
 * fresh container per file, `prisma migrate deploy` in `beforeAll`, every
 * test seeds its own distinct fixture data (no shared truncation between
 * tests).
 *
 * ----------------------------------------------------------------------------
 * WHY THIS IS A SEPARATE PORT, NOT A REUSE OF `favorites`'s repository
 * (same R2 module-boundary discipline as `ImportWatchWriterPort` not
 * depending on `tracking`):
 * ----------------------------------------------------------------------------
 * `apps/api/src/favorites/infrastructure/prisma-favorites.repository.ts`
 * already has a `create(input: { userId; showId?; movieId? })` — but its
 * return shape (`{ record: FavoriteRecord; created: boolean }`, enriched with
 * a Prisma `include` of the show/movie's title/posterPath for the
 * `FavoritesController` response) is a `favorites`-module HTTP-response
 * concern the import pipeline has no use for and should not depend on. The
 * `import` module gets its own narrow write port
 * (`ImportFavoriteWriterPort`), consistent with `ImportWatchWriterPort`
 * already not depending on `tracking`'s concrete classes.
 *
 * Two files to create:
 *
 *   // apps/api/src/import/application/ports/import-favorite-writer.port.ts
 *   export interface ImportFavoriteWriterPort {
 *     upsertFavoriteShow(userId: string, showId: string): Promise<void>;
 *   }
 *   export const IMPORT_FAVORITE_WRITER = Symbol('IMPORT_FAVORITE_WRITER');
 *
 *   // apps/api/src/import/infrastructure/prisma-import-favorite-writer.repository.ts
 *   import { Injectable } from '@nestjs/common';
 *   import { Prisma } from '@prisma/client';
 *   import type { PrismaService } from '../../common/prisma/prisma.service.js';
 *   import type { ImportFavoriteWriterPort } from '../application/ports/import-favorite-writer.port.js';
 *
 *   @Injectable()
 *   export class PrismaImportFavoriteWriterRepository implements ImportFavoriteWriterPort {
 *     constructor(private readonly prisma: PrismaService) {}
 *
 *     async upsertFavoriteShow(userId: string, showId: string): Promise<void> {
 *       try {
 *         await this.prisma.favorite.create({ data: { userId, showId } });
 *       } catch (error) {
 *         if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
 *           throw error;
 *         }
 *         // Already favorited — no-op. Unlike `upsertTrackedShow`
 *         // (`ImportWatchWriterPort`), a `Favorite` row has no mutable field
 *         // to last-write-wins onto: existence IS the whole state. So the
 *         // idempotence strategy here is "create, catch P2002, no-op" (the
 *         // exact pattern already used by
 *         // `PrismaFavoritesRepository.create`), NOT a Prisma `upsert`.
 *       }
 *     }
 *   }
 *
 * UNIQUE constraint this behavior relies on (verified directly against
 * `apps/api/prisma/schema.prisma`, `Favorite` model): `@@unique([userId,
 * showId])` — Prisma compiles this compound-key name to `userId_showId`
 * (same name already used by `PrismaFavoritesRepository.findExisting`).
 * ALREADY EXISTS on the model (alongside `@@unique([userId, movieId])`,
 * unused by this narrow method — only the show-favorite side is in scope for
 * T-d3, per the task's own naming: `upsertFavoriteShow`). NO MIGRATION NEEDED
 * for this tranche.
 *
 * Schema note (do not "fix" this, it is intentional): `Favorite.showId` and
 * `Favorite.movieId` are both nullable, and the model's own doc comment
 * states they are mutually exclusive — "exactly one of show/movie" —
 * enforced by a hand-written CHECK constraint (not expressible in Prisma's
 * schema language yet). The tests below therefore only ever set `showId`
 * (never `movieId`), producing a show-only `Favorite`.
 *
 * ----------------------------------------------------------------------------
 * IDEMPOTENCE STRATEGY CONTRAST — "create + catch P2002" here vs. "upsert"
 * for `upsertTrackedShow`/`upsertTrackedMovie`
 * ----------------------------------------------------------------------------
 * `TrackedItem.status` is mutable, current-state data (last-write-wins is
 * correct — see `import-watch-writer.integration-spec.ts`'s own NOTE). A
 * `Favorite` row carries no such mutable field: `upsertFavoriteShow` only
 * ever needs the row to EXIST, never to change once it does. A Prisma
 * `upsert` would work too (its `update: {}` would just be a no-op write),
 * but "create, catch P2002" is the pattern this codebase already uses for
 * exactly this shape (`PrismaFavoritesRepository.create`, ADR-0010) — this
 * tranche follows that precedent rather than introducing a second idiom for
 * the same problem.
 * ============================================================================
 */
describe('import favorite writer (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let writer: PrismaImportFavoriteWriterRepository;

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
    // to the test container is structurally compatible (same cast used by
    // `import-watch-writer.integration-spec.ts` and
    // `import-repositories.integration-spec.ts`).
    writer = new PrismaImportFavoriteWriterRepository(prisma as unknown as PrismaService);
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
   * Fixture helper: creates a Show directly via Prisma (bypassing the writer
   * under test, and bypassing the `catalog` module entirely) so tests have a
   * real UUID satisfying `Favorite.showId`'s FK (`onDelete: Cascade` to
   * `shows.id`, schema.prisma). `tmdbId` is deliberately unique per call (via
   * `tmdbIdSeed`) to avoid colliding with `Show.tmdbId`'s own `@unique`
   * constraint across tests in this file.
   */
  async function createShow(tmdbIdSeed: number) {
    return prisma.show.create({
      data: { tmdbId: tmdbIdSeed, title: `Fixture Show ${tmdbIdSeed}` },
    });
  }

  describe('upsertFavoriteShow — creates a Favorite when none exists yet', () => {
    it('creates a new Favorite(userId, showId) with no movie set', async () => {
      const user = await createUser('favorite-writer-create@bingelog.test');
      const show = await createShow(920001);

      await writer.upsertFavoriteShow(user.id, show.id);

      const row = await prisma.favorite.findUniqueOrThrow({
        where: { userId_showId: { userId: user.id, showId: show.id } },
      });
      expect(row.userId).toBe(user.id);
      expect(row.showId).toBe(show.id);
      // show XOR movie (Favorite doc comment / hand-written CHECK
      // constraint, schema.prisma): a show-only favorite must leave
      // `movieId` null.
      expect(row.movieId).toBeNull();
    });
  });

  describe('upsertFavoriteShow — idempotence (create + catch P2002, no-op on replay)', () => {
    it('replaying the EXACT SAME (userId, showId) a second time does not error and does not duplicate the row', async () => {
      const user = await createUser('favorite-writer-replay-twice@bingelog.test');
      const show = await createShow(920002);

      await writer.upsertFavoriteShow(user.id, show.id);
      await expect(writer.upsertFavoriteShow(user.id, show.id)).resolves.toBeUndefined();

      await expect(
        prisma.favorite.count({ where: { userId: user.id, showId: show.id } }),
      ).resolves.toBe(1);
    });

    it('replaying the SAME (userId, showId) a THIRD time still does not error and still leaves exactly one row', async () => {
      const user = await createUser('favorite-writer-replay-thrice@bingelog.test');
      const show = await createShow(920003);

      await writer.upsertFavoriteShow(user.id, show.id);
      await writer.upsertFavoriteShow(user.id, show.id);
      await expect(writer.upsertFavoriteShow(user.id, show.id)).resolves.toBeUndefined();

      const rows = await prisma.favorite.findMany({ where: { userId: user.id, showId: show.id } });
      expect(rows).toHaveLength(1);
    });
  });

  describe('upsertFavoriteShow — isolation (scoped by userId)', () => {
    it('is scoped by userId — two different users favoriting the SAME show each get their own Favorite row', async () => {
      const userA = await createUser('favorite-writer-isolation-a@bingelog.test');
      const userB = await createUser('favorite-writer-isolation-b@bingelog.test');
      const show = await createShow(920004);

      await writer.upsertFavoriteShow(userA.id, show.id);
      await writer.upsertFavoriteShow(userB.id, show.id);

      const rowA = await prisma.favorite.findUniqueOrThrow({
        where: { userId_showId: { userId: userA.id, showId: show.id } },
      });
      const rowB = await prisma.favorite.findUniqueOrThrow({
        where: { userId_showId: { userId: userB.id, showId: show.id } },
      });
      expect(rowA.userId).toBe(userA.id);
      expect(rowB.userId).toBe(userB.id);
    });

    it('favoriting a show for user A never creates or affects any Favorite row for user B', async () => {
      const userA = await createUser('favorite-writer-isolation-no-leak-a@bingelog.test');
      const userB = await createUser('favorite-writer-isolation-no-leak-b@bingelog.test');
      const show = await createShow(920005);

      await writer.upsertFavoriteShow(userA.id, show.id);

      await expect(
        prisma.favorite.count({ where: { userId: userB.id, showId: show.id } }),
      ).resolves.toBe(0);
      await expect(
        prisma.favorite.count({ where: { userId: userA.id, showId: show.id } }),
      ).resolves.toBe(1);
    });
  });

  describe('DI token', () => {
    it('IMPORT_FAVORITE_WRITER is a defined symbol', () => {
      expect(typeof IMPORT_FAVORITE_WRITER).toBe('symbol');
    });
  });
});

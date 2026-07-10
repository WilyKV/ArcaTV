import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';

// T-e (RED): neither of these two modules exists yet — see the NOTE block
// below. Importing them here is intentional: until the Green-phase developer
// creates both files, this whole spec file fails to type-check (ts-jest
// surfaces that as every test in the file failing), which is the expected
// Red state — same convention as
// `apps/api/test/import-favorite-writer.integration-spec.ts` and
// `apps/api/test/import-rating-writer.integration-spec.ts`.
import { IMPORT_LIST_WRITER } from '../src/import/application/ports/import-list-writer.port.js';
import { PrismaImportListWriterRepository } from '../src/import/infrastructure/prisma-import-list-writer.repository.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-e (import writer: listes)
 * ============================================================================
 * Real Postgres, real repository, no mocks — same disposable-container
 * pattern as `import-favorite-writer.integration-spec.ts` /
 * `import-rating-writer.integration-spec.ts`: one fresh container per file,
 * `prisma migrate deploy` in `beforeAll`, every test seeds its own distinct
 * fixture data (no shared truncation between tests).
 *
 * ----------------------------------------------------------------------------
 * WHY THIS IS A SEPARATE PORT, NOT A REUSE OF `lists`'s own
 * `PrismaListsRepository`/`CreateListUseCase`
 * ----------------------------------------------------------------------------
 * `lists/application/use-cases/create-list.use-case.ts` does a (userId, name)
 * case-insensitive PRE-CHECK and, on collision, throws `DuplicateListNameError`
 * — correct for an interactive "Create list" HTTP endpoint (the user typed a
 * name that collides, they should be told), but WRONG for an idempotent,
 * re-runnable import pass: re-processing the same `lists-prod-lists.csv` row
 * a second time (a safe retry after a partial job, per ADR-0010) must REUSE
 * the existing list, never throw. So this port's `findOrCreateListByName` is
 * intentionally find-or-create, never "create or 409" — same module-boundary
 * discipline already applied to `ImportFavoriteWriterPort`/
 * `ImportRatingWriterPort` not depending on their sibling modules' concrete
 * repositories/use-cases.
 *
 * `PrismaListsRepository.createListItem` (lists module) IS already
 * idempotent (create + catch P2002 + re-find, ADR-0010) and IS the direct
 * behavioral precedent for `upsertShowListItem`/`upsertMovieListItem` below
 * — but it is still not reused directly: it lives in the `lists` module,
 * returns an HTTP-response-shaped `{ record: ListItemRecord; created:
 * boolean }` (enriched with the show/movie's title/posterPath via a Prisma
 * `include`) the import pipeline has no use for, and this repository's
 * narrower `Promise<void>` return keeps the import pipeline decoupled from
 * that shape the same way `ImportFavoriteWriterPort` is decoupled from
 * `PrismaFavoritesRepository.create`'s enriched return.
 *
 * Two files to create:
 *
 *   // apps/api/src/import/application/ports/import-list-writer.port.ts
 *   export interface ImportListWriterPort {
 *     findOrCreateListByName(userId: string, name: string): Promise<{ listId: string }>;
 *     upsertShowListItem(listId: string, showId: string): Promise<void>;
 *     upsertMovieListItem(listId: string, movieId: string): Promise<void>;
 *   }
 *   export const IMPORT_LIST_WRITER = Symbol('IMPORT_LIST_WRITER');
 *
 *   // apps/api/src/import/infrastructure/prisma-import-list-writer.repository.ts
 *   import { Injectable } from '@nestjs/common';
 *   import { Prisma } from '@prisma/client';
 *   import type { PrismaService } from '../../common/prisma/prisma.service.js';
 *   import type { ImportListWriterPort } from '../application/ports/import-list-writer.port.js';
 *
 *   function isUniqueConstraintViolation(error: unknown): boolean {
 *     return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
 *   }
 *
 *   @Injectable()
 *   export class PrismaImportListWriterRepository implements ImportListWriterPort {
 *     constructor(private readonly prisma: PrismaService) {}
 *
 *     async findOrCreateListByName(userId: string, name: string): Promise<{ listId: string }> {
 *       const existing = await this.findByNameCaseInsensitive(userId, name);
 *       if (existing !== null) {
 *         return { listId: existing.id };
 *       }
 *       try {
 *         const created = await this.prisma.list.create({ data: { userId, name } });
 *         return { listId: created.id };
 *       } catch (error) {
 *         if (!isUniqueConstraintViolation(error)) {
 *           throw error;
 *         }
 *         // TOCTOU race on the CI-unique index (`lists_user_id_lower_name_key`,
 *         // migration 20260706180000_add_list_name_unique_ci) — the winner of
 *         // the race already committed a row, re-find it instead of 409ing
 *         // (see the module-boundary rationale above: import is always
 *         // idempotent, never throws DuplicateListNameError).
 *         const raced = await this.findByNameCaseInsensitive(userId, name);
 *         if (raced === null) {
 *           throw error;
 *         }
 *         return { listId: raced.id };
 *       }
 *     }
 *
 *     private async findByNameCaseInsensitive(userId: string, name: string): Promise<{ id: string } | null> {
 *       const rows = await this.prisma.$queryRaw<Array<{ id: string }>>(
 *         Prisma.sql`SELECT id FROM lists WHERE user_id = ${userId}::uuid AND lower(name) = lower(${name}) LIMIT 1`,
 *       );
 *       return rows[0] ?? null;
 *     }
 *
 *     async upsertShowListItem(listId: string, showId: string): Promise<void> {
 *       await this.upsertListItem(listId, { showId });
 *     }
 *
 *     async upsertMovieListItem(listId: string, movieId: string): Promise<void> {
 *       await this.upsertListItem(listId, { movieId });
 *     }
 *
 *     private async upsertListItem(listId: string, target: { showId?: string; movieId?: string }): Promise<void> {
 *       const position = await this.nextPositionFor(listId);
 *       try {
 *         await this.prisma.listItem.create({ data: { listId, position, ...target } });
 *       } catch (error) {
 *         if (!isUniqueConstraintViolation(error)) {
 *           throw error;
 *         }
 *         // Already in the list (@@unique([listId, showId]) / ([listId,
 *         // movieId])) — no-op, same "create + catch P2002" idempotence
 *         // idiom as `PrismaImportFavoriteWriterRepository.upsertFavoriteShow`.
 *       }
 *     }
 *
 *     private async nextPositionFor(listId: string): Promise<number> {
 *       const aggregate = await this.prisma.listItem.aggregate({ where: { listId }, _max: { position: true } });
 *       return (aggregate._max.position ?? -1) + 1;
 *     }
 *   }
 *
 * ----------------------------------------------------------------------------
 * `isPublic` — NEVER set by this writer (schema.prisma default `false`):
 * ----------------------------------------------------------------------------
 * `findOrCreateListByName`'s `create` call above deliberately omits
 * `isPublic` entirely — it takes `List.isPublic`'s schema default (`false`).
 * An imported list is never made public by the mere act of importing it; a
 * user must opt in via the ordinary `lists` HTTP API afterwards. Do not "fix"
 * this by threading an `isPublic` param through — TV Time's own export has
 * no reliable signal for this (the Path A "collection" meta-row DOES carry
 * an `is_public` column per docs/import-schema.md §3.9, but it is NOT part
 * of the `list-collection` `ImportItem` shape the parser produces —
 * `lists.parser.ts` deliberately drops it, out of scope for M1).
 *
 * UNIQUE / CHECK constraints this behavior relies on (verified directly
 * against `apps/api/prisma/schema.prisma` + its migrations, NO MIGRATION
 * NEEDED for this tranche):
 *   - `lists_user_id_lower_name_key` — CI unique index on `(user_id,
 *     lower(name))`, migration `20260706180000_add_list_name_unique_ci`.
 *   - `ListItem.@@unique([listId, showId])` / `@@unique([listId, movieId])`
 *     — Prisma compiles these to `listId_showId` / `listId_movieId` (same
 *     names already used by `PrismaListsRepository.findExistingListItem`).
 *   - `list_items_exactly_one_target` CHECK (`num_nonnulls(show_id,
 *     movie_id) = 1`), `20260705193119_init/migration.sql` — this writer
 *     never sets both `showId` and `movieId` on the same call, so it is
 *     never at risk of violating this constraint.
 * ============================================================================
 */
describe('import list writer (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let writer: PrismaImportListWriterRepository;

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
    // every other `import-*-writer.integration-spec.ts` file).
    writer = new PrismaImportListWriterRepository(prisma as unknown as PrismaService);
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
   * under test and the `catalog` module entirely) so tests have a real UUID
   * satisfying `ListItem.showId`'s FK. `tmdbId` is deliberately unique per
   * call to avoid colliding with `Show.tmdbId`'s own `@unique` constraint
   * (same pattern as `import-favorite-writer.integration-spec.ts`).
   */
  async function createShow(tmdbIdSeed: number) {
    return prisma.show.create({ data: { tmdbId: tmdbIdSeed, title: `Fixture Show ${tmdbIdSeed}` } });
  }

  /** Same rationale as `createShow`, for `ListItem.movieId`'s FK. */
  async function createMovie(tmdbIdSeed: number) {
    return prisma.movie.create({ data: { tmdbId: tmdbIdSeed, title: `Fixture Movie ${tmdbIdSeed}` } });
  }

  async function listItemsOrderedByPosition(listId: string) {
    return prisma.listItem.findMany({ where: { listId }, orderBy: { position: 'asc' } });
  }

  describe('findOrCreateListByName — creates a List when none exists yet', () => {
    it('creates a new List(userId, name) with description null and isPublic false', async () => {
      const user = await createUser('list-writer-create@bingelog.test');

      const { listId } = await writer.findOrCreateListByName(user.id, 'Favorite Movies');

      const row = await prisma.list.findUniqueOrThrow({ where: { id: listId } });
      expect(row.userId).toBe(user.id);
      expect(row.name).toBe('Favorite Movies');
      expect(row.description).toBeNull();
      expect(row.isPublic).toBe(false);
    });
  });

  describe('findOrCreateListByName — idempotence (find-or-create, never DuplicateListNameError)', () => {
    it('returns the SAME listId when called twice with the exact same (userId, name), and does not duplicate the row', async () => {
      const user = await createUser('list-writer-replay-exact@bingelog.test');

      const first = await writer.findOrCreateListByName(user.id, 'Favorite Series');
      const second = await writer.findOrCreateListByName(user.id, 'Favorite Series');

      expect(second.listId).toBe(first.listId);
      await expect(
        prisma.list.count({ where: { userId: user.id, name: 'Favorite Series' } }),
      ).resolves.toBe(1);
    });

    it('reuses the SAME list for a DIFFERENT CASING of the same name, without creating a duplicate row and without throwing', async () => {
      const user = await createUser('list-writer-replay-ci@bingelog.test');

      const first = await writer.findOrCreateListByName(user.id, 'Favorite Movies');
      await expect(writer.findOrCreateListByName(user.id, 'favorite movies')).resolves.toEqual({
        listId: first.listId,
      });
      await expect(writer.findOrCreateListByName(user.id, 'FAVORITE MOVIES')).resolves.toEqual({
        listId: first.listId,
      });

      const rows = await prisma.list.findMany({ where: { userId: user.id } });
      expect(rows).toHaveLength(1);
    });

    it('never flips an existing list to isPublic on a re-run', async () => {
      const user = await createUser('list-writer-isPublic-stable@bingelog.test');

      await writer.findOrCreateListByName(user.id, 'Favorites');
      await writer.findOrCreateListByName(user.id, 'Favorites');

      const row = await prisma.list.findFirstOrThrow({ where: { userId: user.id, name: 'Favorites' } });
      expect(row.isPublic).toBe(false);
    });

    it('a genuine race — two concurrent calls with the same (userId, name) — still leaves exactly one List row', async () => {
      const user = await createUser('list-writer-race@bingelog.test');

      const [first, second] = await Promise.all([
        writer.findOrCreateListByName(user.id, 'Concurrent List'),
        writer.findOrCreateListByName(user.id, 'Concurrent List'),
      ]);

      expect(second.listId).toBe(first.listId);
      await expect(
        prisma.list.count({ where: { userId: user.id, name: 'Concurrent List' } }),
      ).resolves.toBe(1);
    });
  });

  describe('findOrCreateListByName — isolation (scoped by userId)', () => {
    it('creates independent List rows for two different users using the exact same name', async () => {
      const userA = await createUser('list-writer-isolation-a@bingelog.test');
      const userB = await createUser('list-writer-isolation-b@bingelog.test');

      const forA = await writer.findOrCreateListByName(userA.id, 'Shared Name');
      const forB = await writer.findOrCreateListByName(userB.id, 'Shared Name');

      expect(forA.listId).not.toBe(forB.listId);
      const rowA = await prisma.list.findUniqueOrThrow({ where: { id: forA.listId } });
      const rowB = await prisma.list.findUniqueOrThrow({ where: { id: forB.listId } });
      expect(rowA.userId).toBe(userA.id);
      expect(rowB.userId).toBe(userB.id);
    });
  });

  describe('upsertShowListItem — creates a ListItem targeting a show', () => {
    it('creates a new ListItem(listId, showId) at position 0 for the first item added to a list', async () => {
      const user = await createUser('list-writer-show-item-create@bingelog.test');
      const { listId } = await writer.findOrCreateListByName(user.id, 'Shows To Watch');
      const show = await createShow(930001);

      await writer.upsertShowListItem(listId, show.id);

      const row = await prisma.listItem.findUniqueOrThrow({ where: { listId_showId: { listId, showId: show.id } } });
      expect(row.listId).toBe(listId);
      expect(row.showId).toBe(show.id);
      // show XOR movie (ListItem doc comment / hand-written CHECK
      // constraint, schema.prisma): a show-only item must leave `movieId` null.
      expect(row.movieId).toBeNull();
      expect(row.position).toBe(0);
    });

    it('assigns an incrementing position (max(position)+1) for a second, different show added to the same list', async () => {
      const user = await createUser('list-writer-show-item-position@bingelog.test');
      const { listId } = await writer.findOrCreateListByName(user.id, 'Shows To Watch');
      const showA = await createShow(930002);
      const showB = await createShow(930003);

      await writer.upsertShowListItem(listId, showA.id);
      await writer.upsertShowListItem(listId, showB.id);

      const rows = await listItemsOrderedByPosition(listId);
      expect(rows.map((row) => row.showId)).toEqual([showA.id, showB.id]);
      expect(rows.map((row) => row.position)).toEqual([0, 1]);
    });
  });

  describe('upsertShowListItem — idempotence (create + catch P2002, no-op on replay)', () => {
    it('replaying the EXACT SAME (listId, showId) a second time does not error, does not duplicate the row, and does not bump position', async () => {
      const user = await createUser('list-writer-show-item-replay@bingelog.test');
      const { listId } = await writer.findOrCreateListByName(user.id, 'Shows To Watch');
      const show = await createShow(930004);

      await writer.upsertShowListItem(listId, show.id);
      await expect(writer.upsertShowListItem(listId, show.id)).resolves.toBeUndefined();

      const rows = await prisma.listItem.findMany({ where: { listId, showId: show.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.position).toBe(0);
    });
  });

  describe('upsertMovieListItem — creates a ListItem targeting a movie', () => {
    it('creates a new ListItem(listId, movieId) at position 0 for the first item added to a list', async () => {
      const user = await createUser('list-writer-movie-item-create@bingelog.test');
      const { listId } = await writer.findOrCreateListByName(user.id, 'Favorite Movies');
      const movie = await createMovie(930005);

      await writer.upsertMovieListItem(listId, movie.id);

      const row = await prisma.listItem.findUniqueOrThrow({
        where: { listId_movieId: { listId, movieId: movie.id } },
      });
      expect(row.listId).toBe(listId);
      expect(row.movieId).toBe(movie.id);
      expect(row.showId).toBeNull();
      expect(row.position).toBe(0);
    });
  });

  describe('upsertMovieListItem — idempotence (create + catch P2002, no-op on replay)', () => {
    it('replaying the EXACT SAME (listId, movieId) a second time does not error, does not duplicate the row, and does not bump position', async () => {
      const user = await createUser('list-writer-movie-item-replay@bingelog.test');
      const { listId } = await writer.findOrCreateListByName(user.id, 'Favorite Movies');
      const movie = await createMovie(930006);

      await writer.upsertMovieListItem(listId, movie.id);
      await writer.upsertMovieListItem(listId, movie.id);
      await expect(writer.upsertMovieListItem(listId, movie.id)).resolves.toBeUndefined();

      const rows = await prisma.listItem.findMany({ where: { listId, movieId: movie.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.position).toBe(0);
    });
  });

  describe('positions increment across MIXED show + movie items on the same list', () => {
    it('assigns strictly increasing positions regardless of item kind (show, movie, show)', async () => {
      const user = await createUser('list-writer-mixed-positions@bingelog.test');
      const { listId } = await writer.findOrCreateListByName(user.id, 'Mixed List');
      const showA = await createShow(930007);
      const movie = await createMovie(930008);
      const showB = await createShow(930009);

      await writer.upsertShowListItem(listId, showA.id);
      await writer.upsertMovieListItem(listId, movie.id);
      await writer.upsertShowListItem(listId, showB.id);

      const rows = await listItemsOrderedByPosition(listId);
      expect(rows.map((row) => row.position)).toEqual([0, 1, 2]);
      expect(rows[0]?.showId).toBe(showA.id);
      expect(rows[1]?.movieId).toBe(movie.id);
      expect(rows[2]?.showId).toBe(showB.id);
    });
  });

  describe('upsertShowListItem / upsertMovieListItem — isolation (scoped by list, via listId)', () => {
    it('adding a show to one list never creates or affects a ListItem on a different list, even for the SAME show', async () => {
      const user = await createUser('list-writer-item-isolation@bingelog.test');
      const { listId: listA } = await writer.findOrCreateListByName(user.id, 'List A');
      const { listId: listB } = await writer.findOrCreateListByName(user.id, 'List B');
      const show = await createShow(930010);

      await writer.upsertShowListItem(listA, show.id);

      await expect(prisma.listItem.count({ where: { listId: listB, showId: show.id } })).resolves.toBe(0);
      await expect(prisma.listItem.count({ where: { listId: listA, showId: show.id } })).resolves.toBe(1);
    });
  });

  describe('DI token', () => {
    it('IMPORT_LIST_WRITER is a defined symbol', () => {
      expect(typeof IMPORT_LIST_WRITER).toBe('symbol');
    });
  });

  /**
   * ============================================================================
   * T-f3 ADDENDUM — "Préconditions de fiabilité (repository layer)" —
   * position atomique pour upsertShowListItem/upsertMovieListItem
   * ============================================================================
   * `private nextPositionFor` currently does a SEPARATE `aggregate({ _max:
   * { position: true } })` read, THEN a separate `create` — two round-trips,
   * not one atomic operation. Two concurrent imports (or an import racing an
   * ordinary "add to list" HTTP request) targeting the SAME `listId` can both
   * read the same `MAX(position)` before either has inserted, and both then
   * try to `create` at the SAME computed position — since `position` has NO
   * uniqueness constraint (only `(listId, showId)` / `(listId, movieId)`
   * do), this does not raise a P2002 the existing "create + catch P2002"
   * idiom could catch; it silently produces two rows with the SAME position
   * (or, if using `Promise.all` with genuinely different `showId`/`movieId`
   * targets, no row is actually lost — but positions collide).
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER:
   *
   * Replace the aggregate-then-create with ONE atomic statement — either a
   * raw `INSERT ... SELECT COALESCE(MAX(position), -1) + 1 ... ON CONFLICT
   * DO NOTHING`, e.g.:
   *
   *   await this.prisma.$executeRaw`
   *     INSERT INTO list_items (id, list_id, show_id, movie_id, position, added_at)
   *     SELECT gen_random_uuid(), ${listId}::uuid, ${target.showId ?? null}::uuid, ${target.movieId ?? null}::uuid,
   *            COALESCE(MAX(position), -1) + 1, now()
   *     FROM list_items WHERE list_id = ${listId}::uuid
   *     ON CONFLICT (list_id, show_id) DO NOTHING
   *   `;
   *   -- (a second statement/branch needed for the movie_id unique index,
   *   -- since Postgres ON CONFLICT can only target ONE unique
   *   -- index/constraint per statement — see `list_items_show_id_key` vs
   *   -- `list_items_movie_id_key`, both from `@@unique([listId, showId])`
   *   -- / `@@unique([listId, movieId])` in schema.prisma)
   *
   * OR a `$transaction` wrapping the existing aggregate+create at
   * Postgres's default (or a stricter) isolation level with the read
   * effectively serialized against concurrent writers to the same `listId`
   * (e.g. `SELECT ... FOR UPDATE` on a per-list advisory/row lock before the
   * aggregate). Either approach is acceptable — this spec deliberately tests
   * the OBSERVABLE contract only (see the "no lost update" test below), not
   * the SQL used to achieve it — but whichever is chosen must still uphold,
   * completely unchanged, every existing test in this file:
   *   - sequential positions 0, 1, 2 for successive adds to the same list
   *     (including MIXED show/movie items, see "positions increment across
   *     MIXED show + movie items" above);
   *   - idempotent no-op (no error, no duplicate row, no position bump) on a
   *     replayed `(listId, showId)` / `(listId, movieId)`;
   *   - CHECK `list_items_exactly_one_target` (show XOR movie) still holds —
   *     never set both `showId` and `movieId` in the same call;
   *   - isolation scoped by `listId` (adding to one list never touches a
   *     different list's positions).
   * ============================================================================
   */
  describe('upsertShowListItem — position atomicity under concurrency (T-f3, no lost update from the old aggregate-then-create race)', () => {
    it('two concurrent calls adding DIFFERENT shows to the SAME list both persist, with distinct, gapless positions (no lost update, no colliding position)', async () => {
      const user = await createUser('list-writer-concurrent-position@bingelog.test');
      const { listId } = await writer.findOrCreateListByName(user.id, 'Concurrent Additions');
      const showA = await createShow(930011);
      const showB = await createShow(930012);

      await Promise.all([writer.upsertShowListItem(listId, showA.id), writer.upsertShowListItem(listId, showB.id)]);

      const rows = await listItemsOrderedByPosition(listId);
      // Both rows must exist — a lost-update race under the OLD
      // aggregate-then-create implementation could silently drop one of
      // them if both reads observed the same MAX(position) and one
      // insert effectively "won" a position the other also claimed.
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.showId).sort()).toEqual([showA.id, showB.id].sort());
      // Positions must be DISTINCT (no collision) and gapless (0 and 1, in
      // SOME order — concurrent calls don't guarantee which one lands
      // first, only that they don't clash).
      expect(rows.map((row) => row.position).sort()).toEqual([0, 1]);
    });
  });
});

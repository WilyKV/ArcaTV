import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';

import { PrismaListsRepository } from '../src/lists/infrastructure/prisma-lists.repository.js';
import { DuplicateListNameError } from '../src/lists/domain/errors.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Integration tests against a REAL Postgres (testcontainers, no shared
 * fixture — mirrors apps/api/test/tracking.integration-spec.ts /
 * favorites.integration-spec.ts). Exercises `PrismaListsRepository` directly
 * (no HTTP, no use-cases).
 *
 * ****************************************************************************
 * REQUIRED PRISMA MIGRATION (this file's "case-insensitive uniqueness" block
 * WILL FAIL without it): prisma/schema.prisma's `List` model currently has NO
 * unique constraint on `(userId, name)` at all — not even a case-SENSITIVE
 * one. Add ONE of:
 *   (a) a raw-SQL migration adding a UNIQUE INDEX on
 *       `(user_id, lower(name))` — mirrors how the show/movie exclusivity
 *       CHECK constraints were hand-added (prisma/migrations/.../migration.sql
 *       — "Prisma has no declarative CHECK support"; the same is true for
 *       expression indexes), e.g.:
 *         CREATE UNIQUE INDEX "lists_user_id_lower_name_key"
 *           ON "lists" (user_id, lower(name));
 *   (b) OR change the `name` column to Postgres's `citext` type (via
 *       `@db.Citext` + the `citext` extension) and add a plain
 *       `@@unique([userId, name])` — citext comparisons/indexes are
 *       inherently case-insensitive.
 * Either way, `PrismaListsRepository.createList` must catch the resulting
 * P2002 (or the raw unique-violation code if using approach (a) via a raw
 * query) the same way `PrismaFavoritesRepository.create` does — though here
 * it must be surfaced as `DuplicateListNameError` (409), NOT silently
 * absorbed into an idempotent success (contrast with favorites/list-items).
 * ****************************************************************************
 *
 * Expected `PrismaListsRepository` surface (apps/api/src/lists/
 * infrastructure/prisma-lists.repository.ts):
 *
 *   createList(input: { userId; name; description? }): Promise<ListRecord>
 *   findListByUserAndNameCaseInsensitive(userId, name, excludeListId?): Promise<ListRecord | null>
 *   findListById(listId): Promise<ListRecord | null>
 *   updateList(listId, input: { name; description? }): Promise<ListRecord>
 *   deleteList(listId): Promise<void>
 *   findListsForUser(userId): Promise<ListSummaryRow[]> // itemCount via a single aggregate, no N+1
 *   createListItem(input: { listId; showId?; movieId? }): Promise<{ record: ListItemRecord; created: boolean }>
 *     // ADR-0010 "catch P2002" idempotence, position = current max + 1 (or 0)
 *   findListItemById(itemId): Promise<ListItemRecord | null>
 *   deleteListItem(itemId): Promise<void>
 *   findListItemsForList(listId): Promise<ListItemRow[]> // ORDER BY position ASC, enriched
 *   findAllListItemIdsForList(listId): Promise<string[]>
 *   reorderListItems(listId, plan: Array<{ itemId; position }>): Promise<void> // single $transaction
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('PrismaListsRepository (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let repository: PrismaListsRepository;
  let queryCount: number;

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

    prisma = new PrismaClient({
      datasources: { db: { url: databaseUrl } },
      log: [{ emit: 'event', level: 'query' }],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
    (prisma as any).$on('query', () => {
      queryCount += 1;
    });
    await prisma.$connect();

    repository = new PrismaListsRepository(prisma);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  async function createUser(email: string) {
    return prisma.user.create({ data: { email, passwordHash: 'test-hash', displayName: 'Test User' } });
  }

  describe('list name uniqueness — CASE-INSENSITIVE per user (requires the migration above)', () => {
    it('rejects creating a second list with the EXACT same name for the same user', async () => {
      const user = await createUser('lists-unique-exact@bingelog.test');
      await repository.createList({ userId: user.id, name: 'Feel-Good Shows' });

      await expect(repository.createList({ userId: user.id, name: 'Feel-Good Shows' })).rejects.toThrow();
    });

    it('rejects creating a second list whose name differs only by CASE', async () => {
      const user = await createUser('lists-unique-case@bingelog.test');
      await repository.createList({ userId: user.id, name: 'Feel-Good Shows' });

      await expect(repository.createList({ userId: user.id, name: 'FEEL-GOOD SHOWS' })).rejects.toThrow();
    });

    it('allows two DIFFERENT users to each have a list with the same name', async () => {
      const userA = await createUser('lists-unique-a@bingelog.test');
      const userB = await createUser('lists-unique-b@bingelog.test');

      await expect(repository.createList({ userId: userA.id, name: 'Shared List Name' })).resolves.toMatchObject({
        userId: userA.id,
      });
      await expect(repository.createList({ userId: userB.id, name: 'Shared List Name' })).resolves.toMatchObject({
        userId: userB.id,
      });
    });

    it('findListByUserAndNameCaseInsensitive matches regardless of case', async () => {
      const user = await createUser('lists-lookup-case@bingelog.test');
      await repository.createList({ userId: user.id, name: 'Mixed Case Title' });

      await expect(
        repository.findListByUserAndNameCaseInsensitive(user.id, 'mixed case title'),
      ).resolves.toMatchObject({ name: 'Mixed Case Title' });
    });
  });

  describe('P2002 race -> DuplicateListNameError (repository-level, bypasses use-case pre-check)', () => {
    // ==========================================================================
    // NOTE FOR THE GREEN-PHASE DEVELOPER (code review Majeur — create-list /
    // rename-list return 500 instead of 409 under a genuine unique-constraint
    // race)
    // ==========================================================================
    // `CreateListUseCase`/`RenameListUseCase` (apps/api/src/lists/application/
    // use-cases/{create-list,rename-list}.use-case.ts) do a check-then-create:
    // they call `findListByUserAndNameCaseInsensitive` first and only throw
    // `DuplicateListNameError` when THAT lookup already finds a collision.
    // Under a genuine TOCTOU race — two requests for the SAME (userId, name)
    // both pass that pre-check before either one has inserted/updated — the
    // SECOND write still hits the DB's own case-insensitive UNIQUE index
    // (`lists_user_id_lower_name_key`, see prisma/migrations/
    // 20260706180000_add_list_name_unique_ci/migration.sql — the index itself
    // IS already applied) and Prisma raises a raw P2002
    // (`Prisma.PrismaClientKnownRequestError`).
    //
    // `PrismaListsRepository.createList`/`updateList`
    // (apps/api/src/lists/infrastructure/prisma-lists.repository.ts) do NOT
    // catch that P2002 today — contrast with `createListItem` in the very
    // same file, which DOES catch it via the already-defined
    // `isUniqueConstraintViolation(error)` helper (ADR-0010 idempotence
    // pattern). The migration's own comment, and this file's original
    // top-of-file note, both CLAIM `createList` "catches the resulting P2002
    // ... and surfaces it as DuplicateListNameError" — that claim is false as
    // of this writing; there is no try/catch around either
    // `this.prisma.list.create(...)` or `this.prisma.list.update(...)`. An
    // uncaught P2002 propagates past `ListsErrorFilter` (which only
    // `@Catch`es the five `ListsDomainError` subclasses — see
    // apps/api/src/lists/interface/lists-error.filter.ts) straight to Nest's
    // default exception handling: an unhandled 500, not the intended 409.
    //
    // The two tests below call `repository.createList`/`repository.
    // updateList` DIRECTLY — bypassing the use-case's pre-check entirely —
    // to force that exact P2002 path DETERMINISTICALLY, instead of relying on
    // a flaky real race between two concurrent HTTP requests. They are
    // stricter than the pre-existing tests in the "list name uniqueness"
    // block above (which only assert a generic `.rejects.toThrow()` and
    // therefore already pass today even though they get a raw Prisma error,
    // not `DuplicateListNameError`): these new tests assert the SPECIFIC
    // error class, which is the whole point of the fix.
    //
    // FIX (apps/api/src/lists/infrastructure/prisma-lists.repository.ts):
    // wrap the body of `createList` AND of `updateList` in a try/catch that
    // calls the existing `isUniqueConstraintViolation(error)` helper and, on
    // a match, throws `new DuplicateListNameError()` (import it from
    // `../domain/errors.js`) instead of letting the raw Prisma error escape.
    // This mirrors `PrismaFavoritesRepository.create`'s P2002 catch
    // structurally, but the outcome here must be a THROWN 409, NOT an
    // idempotent absorbed success like favorites/list-items — there is no
    // sensible "existing resource" to return instead, since two DIFFERENT
    // list rows are racing for the same name, not the same logical item.
    // ==========================================================================

    it('createList: a second createList() call for the same user with a CASE-DIFFERENT name throws DuplicateListNameError, not a raw Prisma error', async () => {
      const user = await createUser('lists-p2002-create@bingelog.test');
      await repository.createList({ userId: user.id, name: 'Race Condition Watchlist' });

      await expect(
        repository.createList({ userId: user.id, name: 'race condition watchlist' }),
      ).rejects.toThrow(DuplicateListNameError);
    });

    it("updateList: renaming a list directly (no use-case pre-check) to match another of the SAME user's list names (case-different) throws DuplicateListNameError", async () => {
      const user = await createUser('lists-p2002-update@bingelog.test');
      const listOne = await repository.createList({ userId: user.id, name: 'Existing List' });
      const listTwo = await repository.createList({ userId: user.id, name: 'List To Rename' });

      // Bypasses RenameListUseCase's own findByUserAndNameCaseInsensitive
      // collision pre-check on purpose — calls the repository method
      // directly, exactly as a genuine concurrent race would reach it.
      await expect(repository.updateList(listTwo.id, { name: 'existing list' })).rejects.toThrow(
        DuplicateListNameError,
      );

      // Non-regression: listOne itself must be left untouched by the failed update.
      await expect(repository.findListById(listOne.id, user.id)).resolves.toMatchObject({ name: 'Existing List' });
    });
  });

  describe('userId scoping', () => {
    it("never returns another user's lists from findListsForUser", async () => {
      const userA = await createUser('lists-scope-a@bingelog.test');
      const userB = await createUser('lists-scope-b@bingelog.test');
      await repository.createList({ userId: userA.id, name: 'A List' });
      await repository.createList({ userId: userB.id, name: 'B List' });

      const listsOfA = await repository.findListsForUser(userA.id);

      expect(listsOfA.every((row) => row.name !== 'B List')).toBe(true);
      expect(listsOfA.some((row) => row.name === 'A List')).toBe(true);
    });
  });

  describe('itemCount has no N+1', () => {
    it('issues a bounded number of queries for findListsForUser regardless of how many lists/items exist', async () => {
      const user = await createUser('lists-no-n-plus-one@bingelog.test');
      for (let index = 0; index < 5; index += 1) {
        const list = await repository.createList({ userId: user.id, name: `List ${index}` });
        const show = await prisma.show.create({ data: { tmdbId: 30000 + index, title: `Show ${index}` } });
        await repository.createListItem({ listId: list.id, showId: show.id });
      }

      queryCount = 0;
      const rows = await repository.findListsForUser(user.id);

      expect(rows.every((row) => row.itemCount === 1)).toBe(true);
      expect(queryCount).toBeLessThanOrEqual(4);
    });
  });

  describe('idempotent list-item creation (ADR-0010, catch P2002)', () => {
    it('re-creating the same (listId, showId) pair returns the EXISTING row, created=false, no duplicate', async () => {
      const user = await createUser('lists-idempotent-item@bingelog.test');
      const list = await repository.createList({ userId: user.id, name: 'Idempotent Item List' });
      const show = await prisma.show.create({ data: { tmdbId: 30100, title: 'Idempotent Item Show' } });

      const first = await repository.createListItem({ listId: list.id, showId: show.id });
      const second = await repository.createListItem({ listId: list.id, showId: show.id });

      expect(second.created).toBe(false);
      expect(second.record.id).toBe(first.record.id);
      await expect(
        prisma.listItem.count({ where: { listId: list.id, showId: show.id } }),
      ).resolves.toBe(1);
    });

    it('assigns increasing positions (0, 1, 2, ...) as items are added, in insertion order', async () => {
      const user = await createUser('lists-position-order@bingelog.test');
      const list = await repository.createList({ userId: user.id, name: 'Position Order List' });
      const showA = await prisma.show.create({ data: { tmdbId: 30101, title: 'Show A' } });
      const showB = await prisma.show.create({ data: { tmdbId: 30102, title: 'Show B' } });

      const first = await repository.createListItem({ listId: list.id, showId: showA.id });
      const second = await repository.createListItem({ listId: list.id, showId: showB.id });

      expect(first.record.position).toBe(0);
      expect(second.record.position).toBe(1);
    });
  });

  describe('cascade deletion', () => {
    it('deleting a List deletes its ListItems (onDelete: Cascade)', async () => {
      const user = await createUser('lists-cascade@bingelog.test');
      const list = await repository.createList({ userId: user.id, name: 'Cascade List' });
      const show = await prisma.show.create({ data: { tmdbId: 30200, title: 'Cascade Show' } });
      await repository.createListItem({ listId: list.id, showId: show.id });

      await repository.deleteList(list.id);

      await expect(prisma.listItem.count({ where: { listId: list.id } })).resolves.toBe(0);
    });
  });

  describe('show/movie exclusivity CHECK constraint on ListItem', () => {
    it('rejects inserting a ListItem row with BOTH showId and movieId set', async () => {
      const user = await createUser('lists-check-both@bingelog.test');
      const list = await repository.createList({ userId: user.id, name: 'Check Both List' });
      const show = await prisma.show.create({ data: { tmdbId: 30300, title: 'Both A' } });
      const movie = await prisma.movie.create({ data: { tmdbId: 30301, title: 'Both B' } });

      await expect(
        prisma.listItem.create({ data: { listId: list.id, showId: show.id, movieId: movie.id } }),
      ).rejects.toThrow();
    });

    it('rejects inserting a ListItem row with NEITHER showId nor movieId set', async () => {
      const user = await createUser('lists-check-neither@bingelog.test');
      const list = await repository.createList({ userId: user.id, name: 'Check Neither List' });

      await expect(prisma.listItem.create({ data: { listId: list.id } })).rejects.toThrow();
    });
  });

  describe('reorder is transactional (all-or-nothing)', () => {
    it('applies a full, valid reorder plan atomically', async () => {
      const user = await createUser('lists-reorder-ok@bingelog.test');
      const list = await repository.createList({ userId: user.id, name: 'Reorder OK List' });
      const showA = await prisma.show.create({ data: { tmdbId: 30400, title: 'Reorder A' } });
      const showB = await prisma.show.create({ data: { tmdbId: 30401, title: 'Reorder B' } });
      const itemA = await repository.createListItem({ listId: list.id, showId: showA.id });
      const itemB = await repository.createListItem({ listId: list.id, showId: showB.id });

      await repository.reorderListItems(list.id, [
        { itemId: itemB.record.id, position: 0 },
        { itemId: itemA.record.id, position: 1 },
      ]);

      const items = await repository.findListItemsForList(list.id);
      expect(items.map((item) => item.itemId)).toEqual([itemB.record.id, itemA.record.id]);
    });

    it('rolls back the ENTIRE reorder when one itemId in the plan does not exist (no partial application)', async () => {
      const user = await createUser('lists-reorder-rollback@bingelog.test');
      const list = await repository.createList({ userId: user.id, name: 'Reorder Rollback List' });
      const show = await prisma.show.create({ data: { tmdbId: 30402, title: 'Reorder Rollback Show' } });
      const item = await repository.createListItem({ listId: list.id, showId: show.id });
      const bogusId = '00000000-0000-7000-8000-000000000000';

      await expect(
        repository.reorderListItems(list.id, [
          { itemId: item.record.id, position: 1 },
          { itemId: bogusId, position: 0 },
        ]),
      ).rejects.toThrow();

      const items = await repository.findListItemsForList(list.id);
      expect(items.find((row) => row.itemId === item.record.id)?.position).toBe(0);
    });
  });
});

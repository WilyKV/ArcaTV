import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';

import { PrismaFavoritesRepository } from '../src/favorites/infrastructure/prisma-favorites.repository.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Integration tests against a REAL Postgres (testcontainers, no shared
 * fixture — mirrors apps/api/test/tracking.integration-spec.ts). Exercises
 * `PrismaFavoritesRepository` directly (no HTTP, no use-cases) — the
 * Prisma/DB-level guarantees the application layer's mocked-port unit tests
 * assume but cannot themselves verify.
 *
 * Expected `PrismaFavoritesRepository` surface (apps/api/src/favorites/
 * infrastructure/prisma-favorites.repository.ts):
 *
 *   create(input: { userId; showId?; movieId? }): Promise<{ record: FavoriteRecord; created: boolean }>
 *     // ADR-0010 "catch P2002" idempotence pattern: attempts
 *     // `prisma.favorite.create(...)` unconditionally; on a UNIQUE
 *     // violation (P2002 — @@unique([userId, showId]) /
 *     // @@unique([userId, movieId])), catches it and falls back to
 *     // `findUnique` for the pre-existing row, returning `created: false`.
 *     // Any OTHER Prisma error must propagate unchanged.
 *   findById(favoriteId): Promise<FavoriteRecord | null>
 *   delete(favoriteId): Promise<void>
 *   findAllForUser(userId): Promise<FavoriteRow[]>
 *     // Scoped by userId, ordered createdAt DESC, enriched via a direct
 *     // Prisma `include` of show/movie (title, posterPath, tmdbId) — same
 *     // pattern as PrismaTrackingRepository.findLibraryPage. No separate
 *     // "CatalogSummary" type exists in this codebase to reuse.
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('PrismaFavoritesRepository (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let repository: PrismaFavoritesRepository;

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

    repository = new PrismaFavoritesRepository(prisma);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  async function createUser(email: string) {
    return prisma.user.create({ data: { email, passwordHash: 'test-hash', displayName: 'Test User' } });
  }

  describe('idempotent create (ADR-0010, catch P2002)', () => {
    it('creates a new Favorite for a (user, show) pair not yet favorited', async () => {
      const user = await createUser('favorite-create-show@bingelog.test');
      const show = await prisma.show.create({ data: { tmdbId: 20001, title: 'Fresh Show' } });

      const result = await repository.create({ userId: user.id, showId: show.id });

      expect(result.created).toBe(true);
      expect(result.record).toMatchObject({ userId: user.id, showId: show.id });
    });

    it('re-creating the SAME (user, show) pair returns the EXISTING row, created=false, no duplicate row', async () => {
      const user = await createUser('favorite-idempotent-show@bingelog.test');
      const show = await prisma.show.create({ data: { tmdbId: 20002, title: 'Idempotent Show' } });

      const first = await repository.create({ userId: user.id, showId: show.id });
      const second = await repository.create({ userId: user.id, showId: show.id });

      expect(second.created).toBe(false);
      expect(second.record.id).toBe(first.record.id);
      await expect(
        prisma.favorite.count({ where: { userId: user.id, showId: show.id } }),
      ).resolves.toBe(1);
    });

    it('re-creating the SAME (user, movie) pair is equally idempotent', async () => {
      const user = await createUser('favorite-idempotent-movie@bingelog.test');
      const movie = await prisma.movie.create({ data: { tmdbId: 20003, title: 'Idempotent Movie' } });

      const first = await repository.create({ userId: user.id, movieId: movie.id });
      const second = await repository.create({ userId: user.id, movieId: movie.id });

      expect(second.created).toBe(false);
      expect(second.record.id).toBe(first.record.id);
      await expect(
        prisma.favorite.count({ where: { userId: user.id, movieId: movie.id } }),
      ).resolves.toBe(1);
    });

    it('allows two DIFFERENT users to each favorite the same show independently', async () => {
      const userA = await createUser('favorite-unique-a@bingelog.test');
      const userB = await createUser('favorite-unique-b@bingelog.test');
      const show = await prisma.show.create({ data: { tmdbId: 20004, title: 'Shared Show' } });

      await expect(repository.create({ userId: userA.id, showId: show.id })).resolves.toMatchObject({
        created: true,
      });
      await expect(repository.create({ userId: userB.id, showId: show.id })).resolves.toMatchObject({
        created: true,
      });
    });
  });

  describe('userId scoping', () => {
    it("never returns another user's favorites from findAllForUser", async () => {
      const userA = await createUser('favorite-scope-a@bingelog.test');
      const userB = await createUser('favorite-scope-b@bingelog.test');
      const showA = await prisma.show.create({ data: { tmdbId: 20005, title: 'A Show' } });
      const showB = await prisma.show.create({ data: { tmdbId: 20006, title: 'B Show' } });
      await repository.create({ userId: userA.id, showId: showA.id });
      await repository.create({ userId: userB.id, showId: showB.id });

      const favoritesOfA = await repository.findAllForUser(userA.id);

      expect(favoritesOfA.every((row) => row.tmdbId !== 20006)).toBe(true);
      expect(favoritesOfA.some((row) => row.tmdbId === 20005)).toBe(true);
    });

    it('orders findAllForUser by createdAt DESC (most recently favorited first)', async () => {
      const user = await createUser('favorite-order@bingelog.test');
      const showOld = await prisma.show.create({ data: { tmdbId: 20007, title: 'Old Favorite' } });
      const showNew = await prisma.show.create({ data: { tmdbId: 20008, title: 'New Favorite' } });
      await repository.create({ userId: user.id, showId: showOld.id });
      await repository.create({ userId: user.id, showId: showNew.id });

      const rows = await repository.findAllForUser(user.id);

      expect(rows[0]?.tmdbId).toBe(20008);
      expect(rows[1]?.tmdbId).toBe(20007);
    });
  });

  describe('deletion', () => {
    it('deletes an existing favorite by id', async () => {
      const user = await createUser('favorite-delete@bingelog.test');
      const show = await prisma.show.create({ data: { tmdbId: 20009, title: 'To Delete' } });
      const created = await repository.create({ userId: user.id, showId: show.id });

      await repository.delete(created.record.id);

      await expect(repository.findById(created.record.id, user.id)).resolves.toBeNull();
    });
  });

  describe('show/movie exclusivity CHECK constraint', () => {
    it('rejects inserting a Favorite row with BOTH showId and movieId set', async () => {
      const user = await createUser('favorite-check-both@bingelog.test');
      const show = await prisma.show.create({ data: { tmdbId: 20010, title: 'Both A' } });
      const movie = await prisma.movie.create({ data: { tmdbId: 20011, title: 'Both B' } });

      await expect(
        prisma.favorite.create({ data: { userId: user.id, showId: show.id, movieId: movie.id } }),
      ).rejects.toThrow();
    });

    it('rejects inserting a Favorite row with NEITHER showId nor movieId set', async () => {
      const user = await createUser('favorite-check-neither@bingelog.test');

      await expect(prisma.favorite.create({ data: { userId: user.id } })).rejects.toThrow();
    });
  });
});

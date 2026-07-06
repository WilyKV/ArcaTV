import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { describe, expect, it, beforeAll, afterAll } from '@jest/globals';

import { PrismaRatingsRepository } from '../src/ratings/infrastructure/prisma-ratings.repository.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * `apps/api/src/ratings/infrastructure/prisma-ratings.repository.ts` does not
 * exist yet — this whole file is RED until it is created. Mirrors
 * apps/api/test/tracking.integration-spec.ts's shape: real Postgres
 * (testcontainers, no shared fixture), `PrismaRatingsRepository` exercised
 * directly (no HTTP, no use-cases) — the Prisma-level / DB-level guarantees
 * the application layer's mocked-port unit tests assume but cannot themselves
 * verify.
 *
 * REQUIRED MIGRATION (the `ratings` table itself already exists — see the
 * `Rating` model in apps/api/prisma/schema.prisma, already fully modeled —
 * but its hand-written CHECK constraints are NOT yet in a migration file):
 *
 *   ALTER TABLE ratings ADD CONSTRAINT ratings_exactly_one_target CHECK (
 *     (CASE WHEN show_id IS NOT NULL THEN 1 ELSE 0 END) +
 *     (CASE WHEN season_id IS NOT NULL THEN 1 ELSE 0 END) +
 *     (CASE WHEN episode_id IS NOT NULL THEN 1 ELSE 0 END) +
 *     (CASE WHEN movie_id IS NOT NULL THEN 1 ELSE 0 END) = 1
 *   );
 *
 *   ALTER TABLE ratings ADD CONSTRAINT ratings_score_range CHECK (score BETWEEN 1 AND 10);
 *
 * (mirrors the existing hand-written CHECK migrations for TrackedItem's
 * show_id/movie_id exclusivity and ListItem's/Favorite's own exclusivity
 * constraints — same pattern, just FOUR mutually-exclusive columns instead
 * of two, plus the additional score-range CHECK which those sibling tables
 * don't need.)
 *
 * Expected `PrismaRatingsRepository` surface
 * (apps/api/src/ratings/infrastructure/prisma-ratings.repository.ts),
 * implementing the union of every application-layer port referenced across
 * the ratings use-case specs (mirrors PrismaTrackingRepository / PrismaFavoritesRepository):
 *
 *   upsertForShow(input: { userId; showId; score; comment }): Promise<{ record: RatingRecord; created: boolean }>
 *   upsertForSeason(input: { userId; seasonId; score; comment }): Promise<{ record: RatingRecord; created: boolean }>
 *   upsertForEpisode(input: { userId; episodeId; score; comment }): Promise<{ record: RatingRecord; created: boolean }>
 *   upsertForMovie(input: { userId; movieId; score; comment }): Promise<{ record: RatingRecord; created: boolean }>
 *   findById(ratingId, userId): Promise<RatingRecord | null>          // scoped by BOTH — ADR-0009
 *   findByUserAndShow(userId, showId): Promise<RatingRecord | null>
 *   findByUserAndSeason(userId, seasonId): Promise<RatingRecord | null>
 *   findByUserAndEpisode(userId, episodeId): Promise<RatingRecord | null>
 *   findByUserAndMovie(userId, movieId): Promise<RatingRecord | null>
 *   delete(ratingId): Promise<void>
 *   findPage(input: { userId; targetType?; page; pageSize }): Promise<{ items: RatingRow[]; totalItems: number }>
 *
 * `upsertFor*` MUST be implemented as a real Prisma `upsert` keyed on the
 * relevant compound unique index (`userId_showId` / `userId_seasonId` /
 * `userId_episodeId` / `userId_movieId` — the field names Prisma generates
 * from `@@unique([userId, showId])` etc.), mirroring
 * `PrismaCatalogCacheRepository.upsertShow`'s `prisma.show.upsert(...)`
 * pattern — NOT a "catch P2002" fallback (contrast with
 * `PrismaFavoritesRepository`'s `create`, which uses catch-P2002 because
 * favorites has no "update" concept; ratings explicitly DOES, per the task
 * decision: "UPSERT ... (200 si maj, 201 si création, via created:boolean)").
 * `created: boolean` can be derived by comparing `createdAt`/`updatedAt`
 * timestamps on the upserted row, or via Prisma's `$transaction` +
 * `findUnique`-then-`upsert` — the exact technique is an implementation
 * detail, as long as re-upserting the SAME (user, target) reports
 * `created: false` and never creates a second row.
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('PrismaRatingsRepository (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let repository: PrismaRatingsRepository;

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

    repository = new PrismaRatingsRepository(prisma as never);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  async function createUser(email: string) {
    return prisma.user.create({ data: { email, passwordHash: 'test-hash', displayName: 'Test User' } });
  }

  async function createShow(tmdbId: number) {
    return prisma.show.create({ data: { tmdbId, title: `Show ${tmdbId}` } });
  }

  async function createSeason(showId: string, seasonNumber = 1) {
    return prisma.season.create({ data: { showId, seasonNumber } });
  }

  async function createEpisode(seasonId: string, episodeNumber = 1) {
    return prisma.episode.create({ data: { seasonId, episodeNumber } });
  }

  async function createMovie(tmdbId: number) {
    return prisma.movie.create({ data: { tmdbId, title: `Movie ${tmdbId}` } });
  }

  describe('CHECK ratings_exactly_one_target', () => {
    it('rejects a raw insert with ZERO targets set', async () => {
      const user = await createUser('ratings-check-zero@bingelog.test');

      await expect(
        prisma.rating.create({ data: { userId: user.id, score: 8 } }),
      ).rejects.toThrow();
    });

    it('rejects a raw insert with TWO targets set (show AND movie)', async () => {
      const user = await createUser('ratings-check-two@bingelog.test');
      const show = await createShow(20001);
      const movie = await createMovie(20002);

      await expect(
        prisma.rating.create({ data: { userId: user.id, showId: show.id, movieId: movie.id, score: 8 } }),
      ).rejects.toThrow();
    });

    it('rejects a raw insert with THREE targets set (show, season, AND episode)', async () => {
      const user = await createUser('ratings-check-three@bingelog.test');
      const show = await createShow(20003);
      const season = await createSeason(show.id);
      const episode = await createEpisode(season.id);

      await expect(
        prisma.rating.create({
          data: { userId: user.id, showId: show.id, seasonId: season.id, episodeId: episode.id, score: 8 },
        }),
      ).rejects.toThrow();
    });

    it('accepts a raw insert with EXACTLY one target set, for each of the four target kinds', async () => {
      const user = await createUser('ratings-check-exactly-one@bingelog.test');
      const show = await createShow(20010);
      const season = await createSeason(show.id, 1);
      const episode = await createEpisode(season.id, 1);
      const movie = await createMovie(20011);

      await expect(
        prisma.rating.create({ data: { userId: user.id, showId: show.id, score: 5 } }),
      ).resolves.toMatchObject({ showId: show.id });
      await expect(
        prisma.rating.create({ data: { userId: user.id, seasonId: season.id, score: 5 } }),
      ).resolves.toMatchObject({ seasonId: season.id });
      await expect(
        prisma.rating.create({ data: { userId: user.id, episodeId: episode.id, score: 5 } }),
      ).resolves.toMatchObject({ episodeId: episode.id });
      await expect(
        prisma.rating.create({ data: { userId: user.id, movieId: movie.id, score: 5 } }),
      ).resolves.toMatchObject({ movieId: movie.id });
    });
  });

  describe('CHECK score BETWEEN 1 AND 10', () => {
    it('rejects a raw insert with score 0', async () => {
      const user = await createUser('ratings-check-score-zero@bingelog.test');
      const movie = await createMovie(20020);

      await expect(
        prisma.rating.create({ data: { userId: user.id, movieId: movie.id, score: 0 } }),
      ).rejects.toThrow();
    });

    it('rejects a raw insert with score 11', async () => {
      const user = await createUser('ratings-check-score-eleven@bingelog.test');
      const movie = await createMovie(20021);

      await expect(
        prisma.rating.create({ data: { userId: user.id, movieId: movie.id, score: 11 } }),
      ).rejects.toThrow();
    });

    it('accepts score exactly at the 1 and 10 boundaries', async () => {
      const user = await createUser('ratings-check-score-boundaries@bingelog.test');
      const movieLow = await createMovie(20022);
      const movieHigh = await createMovie(20023);

      await expect(
        prisma.rating.create({ data: { userId: user.id, movieId: movieLow.id, score: 1 } }),
      ).resolves.toMatchObject({ score: 1 });
      await expect(
        prisma.rating.create({ data: { userId: user.id, movieId: movieHigh.id, score: 10 } }),
      ).resolves.toMatchObject({ score: 10 });
    });
  });

  describe('@@unique per target — upsertFor* is idempotent (no duplicate row on re-upsert)', () => {
    it('upsertForShow: creates on first call (created:true), updates in place on second (created:false)', async () => {
      const user = await createUser('ratings-upsert-show@bingelog.test');
      const show = await createShow(20030);

      const first = await repository.upsertForShow({ userId: user.id, showId: show.id, score: 6, comment: null });
      const second = await repository.upsertForShow({ userId: user.id, showId: show.id, score: 9, comment: 'Better on rewatch' });

      expect(first.created).toBe(true);
      expect(second.created).toBe(false);
      expect(second.record.id).toBe(first.record.id);
      expect(second.record.score).toBe(9);
      await expect(prisma.rating.count({ where: { userId: user.id, showId: show.id } })).resolves.toBe(1);
    });

    it('upsertForSeason: no duplicate row on re-upsert', async () => {
      const user = await createUser('ratings-upsert-season@bingelog.test');
      const show = await createShow(20031);
      const season = await createSeason(show.id, 1);

      await repository.upsertForSeason({ userId: user.id, seasonId: season.id, score: 7, comment: null });
      await repository.upsertForSeason({ userId: user.id, seasonId: season.id, score: 8, comment: null });

      await expect(prisma.rating.count({ where: { userId: user.id, seasonId: season.id } })).resolves.toBe(1);
    });

    it('upsertForEpisode: no duplicate row on re-upsert', async () => {
      const user = await createUser('ratings-upsert-episode@bingelog.test');
      const show = await createShow(20032);
      const season = await createSeason(show.id, 1);
      const episode = await createEpisode(season.id, 1);

      await repository.upsertForEpisode({ userId: user.id, episodeId: episode.id, score: 10, comment: null });
      await repository.upsertForEpisode({ userId: user.id, episodeId: episode.id, score: 4, comment: null });

      await expect(prisma.rating.count({ where: { userId: user.id, episodeId: episode.id } })).resolves.toBe(1);
    });

    it('upsertForMovie: no duplicate row on re-upsert', async () => {
      const user = await createUser('ratings-upsert-movie@bingelog.test');
      const movie = await createMovie(20033);

      await repository.upsertForMovie({ userId: user.id, movieId: movie.id, score: 5, comment: null });
      await repository.upsertForMovie({ userId: user.id, movieId: movie.id, score: 6, comment: null });

      await expect(prisma.rating.count({ where: { userId: user.id, movieId: movie.id } })).resolves.toBe(1);
    });

    it('allows two DIFFERENT users to each rate the same movie independently', async () => {
      const userA = await createUser('ratings-upsert-two-users-a@bingelog.test');
      const userB = await createUser('ratings-upsert-two-users-b@bingelog.test');
      const movie = await createMovie(20034);

      await expect(
        repository.upsertForMovie({ userId: userA.id, movieId: movie.id, score: 3, comment: null }),
      ).resolves.toMatchObject({ created: true });
      await expect(
        repository.upsertForMovie({ userId: userB.id, movieId: movie.id, score: 9, comment: null }),
      ).resolves.toMatchObject({ created: true });
      await expect(prisma.rating.count({ where: { movieId: movie.id } })).resolves.toBe(2);
    });
  });

  describe('userId scoping', () => {
    it('findById never returns another user\'s rating', async () => {
      const userA = await createUser('ratings-scope-a@bingelog.test');
      const userB = await createUser('ratings-scope-b@bingelog.test');
      const movie = await createMovie(20040);
      const { record } = await repository.upsertForMovie({ userId: userA.id, movieId: movie.id, score: 7, comment: null });

      await expect(repository.findById(record.id, userB.id)).resolves.toBeNull();
      await expect(repository.findById(record.id, userA.id)).resolves.toMatchObject({ id: record.id });
    });

    it('findPage never returns another user\'s ratings', async () => {
      const userA = await createUser('ratings-scope-page-a@bingelog.test');
      const userB = await createUser('ratings-scope-page-b@bingelog.test');
      const movieA = await createMovie(20041);
      const movieB = await createMovie(20042);
      await repository.upsertForMovie({ userId: userA.id, movieId: movieA.id, score: 7, comment: null });
      await repository.upsertForMovie({ userId: userB.id, movieId: movieB.id, score: 3, comment: null });

      const page = await repository.findPage({ userId: userA.id, page: 1, pageSize: 20 });

      expect(page.items.every((item) => item.id !== undefined)).toBe(true);
      await expect(prisma.rating.count({ where: { userId: userA.id } })).resolves.toBe(page.totalItems);
    });
  });

  describe('dispatch across the four target kinds via findPage', () => {
    it('a single page can contain ratings for all four target kinds at once', async () => {
      const user = await createUser('ratings-dispatch-all@bingelog.test');
      const show = await createShow(20050);
      const season = await createSeason(show.id, 1);
      const episode = await createEpisode(season.id, 1);
      const movie = await createMovie(20051);

      await repository.upsertForShow({ userId: user.id, showId: show.id, score: 5, comment: null });
      await repository.upsertForSeason({ userId: user.id, seasonId: season.id, score: 6, comment: null });
      await repository.upsertForEpisode({ userId: user.id, episodeId: episode.id, score: 7, comment: null });
      await repository.upsertForMovie({ userId: user.id, movieId: movie.id, score: 8, comment: null });

      const page = await repository.findPage({ userId: user.id, page: 1, pageSize: 20 });

      expect(page.totalItems).toBe(4);
    });

    it('filters findPage by targetType', async () => {
      const user = await createUser('ratings-dispatch-filter@bingelog.test');
      const show = await createShow(20052);
      const movie = await createMovie(20053);
      await repository.upsertForShow({ userId: user.id, showId: show.id, score: 5, comment: null });
      await repository.upsertForMovie({ userId: user.id, movieId: movie.id, score: 6, comment: null });

      const page = await repository.findPage({ userId: user.id, targetType: 'movie', page: 1, pageSize: 20 });

      expect(page.totalItems).toBe(1);
      expect(page.items.every((item) => item.targetType === 'movie')).toBe(true);
    });
  });

  describe('delete', () => {
    it('removes the rating row', async () => {
      const user = await createUser('ratings-delete@bingelog.test');
      const movie = await createMovie(20060);
      const { record } = await repository.upsertForMovie({ userId: user.id, movieId: movie.id, score: 5, comment: null });

      await repository.delete(record.id);

      await expect(prisma.rating.count({ where: { id: record.id } })).resolves.toBe(0);
    });
  });
});

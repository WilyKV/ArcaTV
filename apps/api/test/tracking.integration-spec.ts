import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient, TrackStatus } from '@prisma/client';
import { describe, expect, it, beforeAll, beforeEach, afterAll } from '@jest/globals';

import { PrismaTrackingRepository } from '../src/tracking/infrastructure/prisma-tracking.repository.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Integration tests against a REAL Postgres (testcontainers, no shared
 * fixture — mirrors prisma-constraints.integration-spec.ts /
 * catalog-cache.integration-spec.ts). Exercises `PrismaTrackingRepository`
 * directly (no HTTP, no use-cases) — the Prisma-level guarantees the
 * application layer's mocked-port unit tests assume but cannot themselves
 * verify:
 *
 *   - UNIQUE(user_id, show_id) / UNIQUE(user_id, movie_id) on TrackedItem,
 *     UNIQUE(user_id, episode_id) on EpisodeWatch (already schema-level
 *     tested in prisma-constraints.integration-spec.ts — this file re-checks
 *     them specifically THROUGH the repository's own methods, since that is
 *     the surface CreateTrackedItemUseCase / MarkEpisodeWatchedUseCase
 *     actually call).
 *   - Every write is correctly scoped by userId — reading library/progress
 *     data for user A never returns user B's rows, at the SQL level (not
 *     just because the use-case remembered to pass the right id).
 *   - Bulk marking (season / up-to-episode) is genuinely transactional:
 *     one failing member of the batch rolls back the WHOLE batch, it never
 *     partially applies.
 *   - The aggregated progress/library read is NOT N+1: fetching progress for
 *     several tracked shows at once must not issue one query per show.
 *
 * PAUSED migration reminder: any test below that persists a `TrackedItem`
 * with `status: TrackStatus.PAUSED` will fail until the Prisma migration
 * described in packages/shared/src/enums/track-status.enum.ts's doc comment
 * has been applied (`prisma migrate dev --name add_paused_track_status`).
 *
 * Expected `PrismaTrackingRepository` surface (apps/api/src/tracking/
 * infrastructure/prisma-tracking.repository.ts), implementing the union of
 * every application-layer port referenced across the tracking use-case
 * specs (mirrors PrismaCatalogCacheRepository implementing
 * CatalogAggregateReaderPort + several use-case-specific ports at once):
 *
 *   createTrackedItem(input: { userId; showId?; movieId?; status }): Promise<TrackedItemRecord>
 *   findTrackedItemByUserAndShow(userId, showId): Promise<TrackedItemRecord | null>
 *   findTrackedItemByUserAndMovie(userId, movieId): Promise<TrackedItemRecord | null>
 *   findTrackedItemById(trackedItemId): Promise<TrackedItemRecord | null>
 *   markEpisodeWatched(input: { userId; episodeId; watchedAt }): Promise<EpisodeWatchRecord> // upsert, idempotent
 *   markManyWatched(input: { userId; episodeIds; watchedAt }): Promise<void> // single $transaction
 *   findWatchedEpisodeIds(userId, showId): Promise<Set<string>>
 *   findLibraryPage(input: { userId; status?; page; pageSize }): Promise<{ items; totalItems }>
 * ============================================================================
 */

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('PrismaTrackingRepository (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let repository: PrismaTrackingRepository;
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
    // Prisma's `$on('query', ...)` overload is only exposed on the client
    // when `log` is typed with `{ emit: 'event' }` entries at the generic
    // level; here `PrismaClient` is constructed as the plain (non-generic)
    // type, so TS falls back to the `$on(eventType: LogLevel, callback)`
    // overload, which typescript-eslint can't narrow — hence the cast and
    // the (necessarily broader) disable of both the explicit-any and the
    // resulting unsafe-call/unsafe-member-access rules it triggers.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
    (prisma as any).$on('query', () => {
      queryCount += 1;
    });
    await prisma.$connect();

    repository = new PrismaTrackingRepository(prisma);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  beforeEach(() => {
    queryCount = 0;
  });

  async function createUser(email: string) {
    return prisma.user.create({ data: { email, passwordHash: 'test-hash', displayName: 'Test User' } });
  }

  async function createShowWithEpisodes(tmdbId: number, episodeCount: number) {
    const show = await prisma.show.create({ data: { tmdbId, title: `Show ${tmdbId}` } });
    const season = await prisma.season.create({ data: { showId: show.id, seasonNumber: 1 } });
    const episodes = [];
    for (let episodeNumber = 1; episodeNumber <= episodeCount; episodeNumber += 1) {
      episodes.push(
        await prisma.episode.create({ data: { seasonId: season.id, episodeNumber } }),
      );
    }
    return { show, season, episodes };
  }

  describe('TrackedItem uniqueness (via the repository, not raw Prisma)', () => {
    it('rejects creating a second TrackedItem for the same (user, show) pair through createTrackedItem', async () => {
      const user = await createUser('tracked-unique-show@bingelog.test');
      const show = await prisma.show.create({ data: { tmdbId: 9001, title: 'Unique Show' } });

      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.PLANNED });

      await expect(
        repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.PLANNED }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('rejects creating a second TrackedItem for the same (user, movie) pair', async () => {
      const user = await createUser('tracked-unique-movie@bingelog.test');
      const movie = await prisma.movie.create({ data: { tmdbId: 9002, title: 'Unique Movie' } });

      await repository.createTrackedItem({ userId: user.id, movieId: movie.id, status: TrackStatus.PLANNED });

      await expect(
        repository.createTrackedItem({ userId: user.id, movieId: movie.id, status: TrackStatus.PLANNED }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('allows two DIFFERENT users to each track the same show independently', async () => {
      const userA = await createUser('tracked-unique-a@bingelog.test');
      const userB = await createUser('tracked-unique-b@bingelog.test');
      const show = await prisma.show.create({ data: { tmdbId: 9003, title: 'Shared Show' } });

      await expect(
        repository.createTrackedItem({ userId: userA.id, showId: show.id, status: TrackStatus.PLANNED }),
      ).resolves.toMatchObject({ userId: userA.id });
      await expect(
        repository.createTrackedItem({ userId: userB.id, showId: show.id, status: TrackStatus.PLANNED }),
      ).resolves.toMatchObject({ userId: userB.id });
    });

    it('persists a TrackedItem created with status PAUSED (requires the track_status enum migration)', async () => {
      const user = await createUser('tracked-paused@bingelog.test');
      const show = await prisma.show.create({ data: { tmdbId: 9004, title: 'Paused Show' } });

      await expect(
        repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.PAUSED }),
      ).resolves.toMatchObject({ status: 'PAUSED' });
    });
  });

  describe('EpisodeWatch idempotence (via markEpisodeWatched, upsert semantics)', () => {
    it('never throws and never creates a duplicate row when marking the same episode watched twice', async () => {
      const user = await createUser('watch-idempotent@bingelog.test');
      const { episodes } = await createShowWithEpisodes(9005, 1);
      const episode = episodes[0];
      if (episode === undefined) {
        throw new Error('test fixture setup failed');
      }

      await repository.markEpisodeWatched({ userId: user.id, episodeId: episode.id, watchedAt: new Date() });
      await repository.markEpisodeWatched({ userId: user.id, episodeId: episode.id, watchedAt: new Date() });

      await expect(
        prisma.episodeWatch.count({ where: { userId: user.id, episodeId: episode.id } }),
      ).resolves.toBe(1);
    });
  });

  describe('userId scoping', () => {
    it('never returns another user\'s tracked items from findLibraryPage', async () => {
      const userA = await createUser('library-scope-a@bingelog.test');
      const userB = await createUser('library-scope-b@bingelog.test');
      const showA = await prisma.show.create({ data: { tmdbId: 9006, title: 'A Show' } });
      const showB = await prisma.show.create({ data: { tmdbId: 9007, title: 'B Show' } });
      await repository.createTrackedItem({ userId: userA.id, showId: showA.id, status: TrackStatus.WATCHING });
      await repository.createTrackedItem({ userId: userB.id, showId: showB.id, status: TrackStatus.WATCHING });

      const page = await repository.findLibraryPage({ userId: userA.id, page: 1, pageSize: 20 });

      expect(page.items.every((item) => item.tmdbId !== 9007)).toBe(true);
      expect(page.items.some((item) => item.tmdbId === 9006)).toBe(true);
    });

    it('never returns another user\'s watched-episode ids from findWatchedEpisodeIds', async () => {
      const userA = await createUser('watch-scope-a@bingelog.test');
      const userB = await createUser('watch-scope-b@bingelog.test');
      const { show, episodes } = await createShowWithEpisodes(9008, 2);
      const [episode1, episode2] = episodes;
      if (episode1 === undefined || episode2 === undefined) {
        throw new Error('test fixture setup failed');
      }
      await repository.markEpisodeWatched({ userId: userA.id, episodeId: episode1.id, watchedAt: new Date() });
      await repository.markEpisodeWatched({ userId: userB.id, episodeId: episode2.id, watchedAt: new Date() });

      const watchedByA = await repository.findWatchedEpisodeIds(userA.id, show.id);

      expect(watchedByA.has(episode1.id)).toBe(true);
      expect(watchedByA.has(episode2.id)).toBe(false);
    });
  });

  describe('bulk marking is transactional (all-or-nothing)', () => {
    it('marks every episode in the batch when all ids are valid', async () => {
      const user = await createUser('bulk-transaction-ok@bingelog.test');
      const { episodes } = await createShowWithEpisodes(9009, 3);
      const episodeIds = episodes.map((episode) => episode.id);

      await repository.markManyWatched({ userId: user.id, episodeIds, watchedAt: new Date() });

      await expect(
        prisma.episodeWatch.count({ where: { userId: user.id, episodeId: { in: episodeIds } } }),
      ).resolves.toBe(3);
    });

    it('rolls back the ENTIRE batch when one episode id in it does not exist (no partial application)', async () => {
      const user = await createUser('bulk-transaction-rollback@bingelog.test');
      const { episodes } = await createShowWithEpisodes(9010, 2);
      const validIds = episodes.map((episode) => episode.id);
      const bogusId = '00000000-0000-7000-8000-000000000000';

      await expect(
        repository.markManyWatched({ userId: user.id, episodeIds: [...validIds, bogusId], watchedAt: new Date() }),
      ).rejects.toThrow();

      await expect(
        prisma.episodeWatch.count({ where: { userId: user.id, episodeId: { in: validIds } } }),
      ).resolves.toBe(0);
    });
  });

  describe('aggregated progress/library read has no N+1', () => {
    it('issues a bounded number of queries for findLibraryPage regardless of how many shows are tracked', async () => {
      const user = await createUser('no-n-plus-one@bingelog.test');
      for (let index = 0; index < 8; index += 1) {
        const { show } = await createShowWithEpisodes(9100 + index, 3);
        await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.WATCHING });
      }

      queryCount = 0;
      await repository.findLibraryPage({ userId: user.id, page: 1, pageSize: 20 });

      // A handful of fixed queries (page + count + aggregate episode/watch
      // counts via GROUP BY, not one query per tracked item) — comfortably
      // bounded well below "one query per row" (8 rows would mean 16+
      // queries under an N+1 implementation).
      expect(queryCount).toBeLessThanOrEqual(6);
    });
  });
});

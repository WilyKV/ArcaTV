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
 *
 * Library overhaul v2 (L3) — effective-status filtering parity: `status`
 * above MUST be interpreted as the EFFECTIVE (derived) status — i.e. the same
 * value `deriveEffectiveStatus` (../src/tracking/domain/
 * derive-effective-status.policy.ts) would compute for that row from its
 * watch progress — NEVER the raw persisted `TrackedItem.status` column
 * directly. Today's implementation filters on the raw column
 * (`where: { status: status as PrismaTrackStatus }` in
 * `PrismaTrackingRepository.findLibraryPage`), so the "effective status
 * filtering parity" describe block below is RED until the repository's SQL
 * applies the same 6-branch CASE ladder as the TS policy BEFORE filtering
 * (see that policy's own "SQL parity (L3)" doc-comment note, which already
 * anticipates this exact cross-check). Deliberately scoped to reuse ONLY the
 * already-existing `status` field on `findLibraryPage`'s input — it asserts
 * new SEMANTICS for an existing parameter, not a new parameter — so it fails
 * FUNCTIONALLY (wrong rows in/out of the page) rather than breaking this
 * file's compilation.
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
      .withDatabase('arcatv_test')
      .withUsername('arcatv')
      .withPassword('arcatv')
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

  it('excludes only the owner’s ignored seasons and preserves watched history', async () => {
    const owner = await createUser('ignore-owner@arcatv.test');
    const other = await createUser('ignore-other@arcatv.test');
    const { show, episodes } = await createShowWithEpisodes(778899, 1);
    const extras = await prisma.season.create({ data: { showId: show.id, seasonNumber: 0 } });
    await prisma.episode.create({ data: { seasonId: extras.id, episodeNumber: 1 } });
    const item = await repository.createTrackedItem({ userId: owner.id, showId: show.id, status: TrackStatus.WATCHING });
    for (const episode of episodes) {
      await repository.markEpisodeWatched({ userId: owner.id, episodeId: episode.id, watchedAt: new Date() });
    }

    expect(await repository.setSeasonIgnored(other.id, item.id, 0, true)).toBe(false);
    expect(await repository.setSeasonIgnored(owner.id, item.id, 99, true)).toBe(false);
    expect(await repository.setSeasonIgnored(owner.id, item.id, 0, true)).toBe(true);
    expect(await repository.setSeasonIgnored(owner.id, item.id, 0, true)).toBe(true);
    expect(await repository.findTrackedItemById(item.id, owner.id)).toMatchObject({ ignoredSeasons: [0] });
    const page = (status: TrackStatus) => repository.findLibraryPage({ userId: owner.id, status, page: 1, pageSize: 20 });
    expect((await page(TrackStatus.COMPLETED)).items[0]).toMatchObject({ watchedEpisodes: 1, totalEpisodes: 1 });
    expect(await repository.countEpisodesByShowId(show.id, [0])).toBe(1);
    expect(await repository.countWatchedEpisodesByUserAndShow(owner.id, show.id, [1])).toBe(0);
    expect(await repository.setSeasonIgnored(owner.id, item.id, 0, false)).toBe(true);
    expect((await page(TrackStatus.WATCHING)).items[0]).toMatchObject({ watchedEpisodes: 1, totalEpisodes: 2 });
  });

  describe('TrackedItem uniqueness (via the repository, not raw Prisma)', () => {
    it('rejects creating a second TrackedItem for the same (user, show) pair through createTrackedItem', async () => {
      const user = await createUser('tracked-unique-show@arcatv.test');
      const show = await prisma.show.create({ data: { tmdbId: 9001, title: 'Unique Show' } });

      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.PLANNED });

      await expect(
        repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.PLANNED }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('rejects creating a second TrackedItem for the same (user, movie) pair', async () => {
      const user = await createUser('tracked-unique-movie@arcatv.test');
      const movie = await prisma.movie.create({ data: { tmdbId: 9002, title: 'Unique Movie' } });

      await repository.createTrackedItem({ userId: user.id, movieId: movie.id, status: TrackStatus.PLANNED });

      await expect(
        repository.createTrackedItem({ userId: user.id, movieId: movie.id, status: TrackStatus.PLANNED }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('allows two DIFFERENT users to each track the same show independently', async () => {
      const userA = await createUser('tracked-unique-a@arcatv.test');
      const userB = await createUser('tracked-unique-b@arcatv.test');
      const show = await prisma.show.create({ data: { tmdbId: 9003, title: 'Shared Show' } });

      await expect(
        repository.createTrackedItem({ userId: userA.id, showId: show.id, status: TrackStatus.PLANNED }),
      ).resolves.toMatchObject({ userId: userA.id });
      await expect(
        repository.createTrackedItem({ userId: userB.id, showId: show.id, status: TrackStatus.PLANNED }),
      ).resolves.toMatchObject({ userId: userB.id });
    });

    it('persists a TrackedItem created with status PAUSED (requires the track_status enum migration)', async () => {
      const user = await createUser('tracked-paused@arcatv.test');
      const show = await prisma.show.create({ data: { tmdbId: 9004, title: 'Paused Show' } });

      await expect(
        repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.PAUSED }),
      ).resolves.toMatchObject({ status: 'PAUSED' });
    });
  });

  describe('EpisodeWatch idempotence (via markEpisodeWatched, upsert semantics)', () => {
    it('never throws and never creates a duplicate row when marking the same episode watched twice', async () => {
      const user = await createUser('watch-idempotent@arcatv.test');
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
      const userA = await createUser('library-scope-a@arcatv.test');
      const userB = await createUser('library-scope-b@arcatv.test');
      const showA = await prisma.show.create({ data: { tmdbId: 9006, title: 'A Show' } });
      const showB = await prisma.show.create({ data: { tmdbId: 9007, title: 'B Show' } });
      await repository.createTrackedItem({ userId: userA.id, showId: showA.id, status: TrackStatus.WATCHING });
      await repository.createTrackedItem({ userId: userB.id, showId: showB.id, status: TrackStatus.WATCHING });

      const page = await repository.findLibraryPage({ userId: userA.id, page: 1, pageSize: 20 });

      expect(page.items.every((item) => item.tmdbId !== 9007)).toBe(true);
      expect(page.items.some((item) => item.tmdbId === 9006)).toBe(true);
    });

    it('never returns another user\'s watched-episode ids from findWatchedEpisodeIds', async () => {
      const userA = await createUser('watch-scope-a@arcatv.test');
      const userB = await createUser('watch-scope-b@arcatv.test');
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
      const user = await createUser('bulk-transaction-ok@arcatv.test');
      const { episodes } = await createShowWithEpisodes(9009, 3);
      const episodeIds = episodes.map((episode) => episode.id);

      await repository.markManyWatched({ userId: user.id, episodeIds, watchedAt: new Date() });

      await expect(
        prisma.episodeWatch.count({ where: { userId: user.id, episodeId: { in: episodeIds } } }),
      ).resolves.toBe(3);
    });

    it('rolls back the ENTIRE batch when one episode id in it does not exist (no partial application)', async () => {
      const user = await createUser('bulk-transaction-rollback@arcatv.test');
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
      const user = await createUser('no-n-plus-one@arcatv.test');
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

  describe('effective-status filtering parity (SQL CASE ladder ≡ deriveEffectiveStatus policy)', () => {
    it('matches a WATCHING show whose progress is complete under an effective status filter of COMPLETED, and excludes it under WATCHING', async () => {
      const user = await createUser('effective-status-a@arcatv.test');
      const { show, episodes } = await createShowWithEpisodes(9200, 3);
      for (const episode of episodes) {
        await repository.markEpisodeWatched({ userId: user.id, episodeId: episode.id, watchedAt: new Date() });
      }
      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.WATCHING });

      const completedPage = await repository.findLibraryPage({
        userId: user.id,
        status: TrackStatus.COMPLETED,
        page: 1,
        pageSize: 20,
      });
      const watchingPage = await repository.findLibraryPage({
        userId: user.id,
        status: TrackStatus.WATCHING,
        page: 1,
        pageSize: 20,
      });

      expect(completedPage.items.some((item) => item.tmdbId === 9200)).toBe(true);
      expect(watchingPage.items.some((item) => item.tmdbId === 9200)).toBe(false);
    });

    it('matches a COMPLETED show whose total grew past its watched count (resync) under an effective status filter of WATCHING, and excludes it under COMPLETED', async () => {
      const user = await createUser('effective-status-b@arcatv.test');
      const { show, season, episodes } = await createShowWithEpisodes(9201, 2);
      for (const episode of episodes) {
        await repository.markEpisodeWatched({ userId: user.id, episodeId: episode.id, watchedAt: new Date() });
      }
      // Simulate a catalog resync that discovers a new episode after the show
      // was already marked fully watched — total grows, watched does not.
      await prisma.episode.create({ data: { seasonId: season.id, episodeNumber: 3 } });
      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.COMPLETED });

      const watchingPage = await repository.findLibraryPage({
        userId: user.id,
        status: TrackStatus.WATCHING,
        page: 1,
        pageSize: 20,
      });
      const completedPage = await repository.findLibraryPage({
        userId: user.id,
        status: TrackStatus.COMPLETED,
        page: 1,
        pageSize: 20,
      });

      expect(watchingPage.items.some((item) => item.tmdbId === 9201)).toBe(true);
      expect(completedPage.items.some((item) => item.tmdbId === 9201)).toBe(false);
    });

    it('keeps a fully-watched PAUSED show matching PAUSED verbatim (an explicit pause is never progress-derived)', async () => {
      const user = await createUser('effective-status-c@arcatv.test');
      const { show, episodes } = await createShowWithEpisodes(9202, 3);
      for (const episode of episodes) {
        await repository.markEpisodeWatched({ userId: user.id, episodeId: episode.id, watchedAt: new Date() });
      }
      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.PAUSED });

      const pausedPage = await repository.findLibraryPage({
        userId: user.id,
        status: TrackStatus.PAUSED,
        page: 1,
        pageSize: 20,
      });

      expect(pausedPage.items.some((item) => item.tmdbId === 9202)).toBe(true);
    });

    it('matches a COMPLETED movie under status COMPLETED verbatim (movies are never progress-derived)', async () => {
      const user = await createUser('effective-status-d@arcatv.test');
      const movie = await prisma.movie.create({ data: { tmdbId: 9203, title: 'Effective Status Movie' } });
      await repository.createTrackedItem({ userId: user.id, movieId: movie.id, status: TrackStatus.COMPLETED });

      const completedPage = await repository.findLibraryPage({
        userId: user.id,
        status: TrackStatus.COMPLETED,
        page: 1,
        pageSize: 20,
      });

      expect(completedPage.items.some((item) => item.tmdbId === 9203)).toBe(true);
    });
  });

  /**
   * Library v2 review M1 finding ("wildcards LIKE non échappés"):
   * `PrismaTrackingRepository.buildLibraryWhere` builds the `search` filter as
   * `Prisma.sql`"title" ILIKE ${`%${input.search}%`}`` — the VALUE is safely
   * parameterized (no SQL injection risk), but `%`, `_` and `\` inside
   * `input.search` are still interpreted by Postgres as LIKE metacharacters
   * (wildcard-any, wildcard-single-char, escape-introducer) instead of as the
   * literal characters the user typed. Every test below is RED today because
   * the repository does not yet escape those three characters before
   * interpolating them into the pattern, nor does it add an `ESCAPE '\'`
   * clause — the GREEN-phase fix is expected to introduce a small, reusable
   * `escapeLike(term: string): string` helper (replacing `\` → `\\`, then
   * `%` → `\%`, then `_` → `\_`, order matters: the backslash itself must be
   * escaped FIRST or it would double-escape the `\%`/`\_` sequences produced
   * by the following two replacements) and use it in `buildLibraryWhere`:
   *   Prisma.sql`"title" ILIKE ${`%${escapeLike(input.search)}%`} ESCAPE '\'`
   */
  describe('search filter escapes LIKE metacharacters (review M1 finding)', () => {
    it('treats a literal "%" in the search term as a literal character, not a wildcard', async () => {
      const user = await createUser('search-percent@arcatv.test');
      const literalMatch = await prisma.show.create({ data: { tmdbId: 9300, title: '100% Wolf' } });
      const decoy = await prisma.show.create({ data: { tmdbId: 9301, title: '1000 Ways' } });
      await repository.createTrackedItem({ userId: user.id, showId: literalMatch.id, status: TrackStatus.PLANNED });
      await repository.createTrackedItem({ userId: user.id, showId: decoy.id, status: TrackStatus.PLANNED });

      const page = await repository.findLibraryPage({ userId: user.id, search: '100%', page: 1, pageSize: 20 });

      expect(page.items.some((item) => item.tmdbId === 9300)).toBe(true);
      expect(page.items.some((item) => item.tmdbId === 9301)).toBe(false);
    });

    it('treats a literal "_" in the search term as a literal character, not a single-character wildcard', async () => {
      const user = await createUser('search-underscore@arcatv.test');
      const literalMatch = await prisma.show.create({ data: { tmdbId: 9302, title: 'S_1' } });
      const decoy = await prisma.show.create({ data: { tmdbId: 9303, title: 'SA1' } });
      await repository.createTrackedItem({ userId: user.id, showId: literalMatch.id, status: TrackStatus.PLANNED });
      await repository.createTrackedItem({ userId: user.id, showId: decoy.id, status: TrackStatus.PLANNED });

      const page = await repository.findLibraryPage({ userId: user.id, search: 'S_1', page: 1, pageSize: 20 });

      expect(page.items.some((item) => item.tmdbId === 9302)).toBe(true);
      expect(page.items.some((item) => item.tmdbId === 9303)).toBe(false);
    });

    it('treats a literal backslash in the search term as a literal character, not an escape introducer', async () => {
      const user = await createUser('search-backslash@arcatv.test');
      const literalMatch = await prisma.show.create({ data: { tmdbId: 9304, title: 'A\\B Show' } });
      const decoy = await prisma.show.create({ data: { tmdbId: 9305, title: 'AB Show' } });
      await repository.createTrackedItem({ userId: user.id, showId: literalMatch.id, status: TrackStatus.PLANNED });
      await repository.createTrackedItem({ userId: user.id, showId: decoy.id, status: TrackStatus.PLANNED });

      const page = await repository.findLibraryPage({ userId: user.id, search: 'A\\B', page: 1, pageSize: 20 });

      expect(page.items.some((item) => item.tmdbId === 9304)).toBe(true);
      expect(page.items.some((item) => item.tmdbId === 9305)).toBe(false);
    });

    it('still matches a case-insensitive substring when the search term has no LIKE metacharacters (non-regression)', async () => {
      const user = await createUser('search-plain@arcatv.test');
      const show = await prisma.show.create({ data: { tmdbId: 9306, title: 'Breaking Wolf' } });
      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.PLANNED });

      const page = await repository.findLibraryPage({ userId: user.id, search: 'wolf', page: 1, pageSize: 20 });

      expect(page.items.some((item) => item.tmdbId === 9306)).toBe(true);
    });
  });

  /**
   * ============================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — GetStatsUseCase / GET /tracking/stats
   * ============================================================================
   * RED: `PrismaTrackingRepository.readStats` does not exist yet — every test
   * below fails to COMPILE (TS2339, no such member) until it is added, not
   * merely to assert wrong values at runtime.
   *
   * Expected new repository method (E6 tranche 1 — personal viewing stats,
   * companion to apps/api/src/tracking/application/use-cases/
   * get-stats.use-case.ts and its spec):
   *
   *   interface RawStats {
   *     watchedEpisodeCount: number;
   *     watchedShowCount: number;
   *     watchedMovieCount: number;
   *     episodesRuntimeMinutes: number;
   *     moviesRuntimeMinutes: number;
   *   }
   *
   *   readStats(userId: string): Promise<RawStats>
   *
   * Aggregation semantics — every number scoped STRICTLY to `userId`, never
   * another user's rows, even for a show/movie BOTH users track:
   * - watchedEpisodeCount = COUNT(*) of EpisodeWatch rows for this userId.
   * - watchedShowCount = COUNT(DISTINCT show.id) across the EpisodeWatch ->
   *   Episode -> Season -> Show join, restricted to this userId's watched
   *   episodes. A show the user TRACKS but has never marked a single episode
   *   watched for does NOT count (tracking != watching).
   * - watchedMovieCount = COUNT(*) of TrackedItem rows for this userId where
   *   movieId IS NOT NULL AND status = 'COMPLETED'.
   * - episodesRuntimeMinutes = SUM(COALESCE(episode.runtimeMinutes, 0)) over
   *   the same watched-episode rows counted above (NULL runtime -> 0, never
   *   NaN/NULL in the aggregate — TMDB runtime gaps must not break the sum).
   * - moviesRuntimeMinutes = SUM(COALESCE(movie.runtimeMinutes, 0)) over the
   *   same COMPLETED-movie rows counted above.
   * `totalRuntimeMinutes` is deliberately NOT part of this method's return —
   * it's computed one layer up by `GetStatsUseCase` as
   * `episodesRuntimeMinutes + moviesRuntimeMinutes` (see the companion unit
   * spec), so a stale/independently-wrong repository-side total can never
   * leak through.
   *
   * Given the existing `findLibraryPage` precedent (a single `$queryRaw` CTE
   * computing several metrics from several tables in one round-trip), the
   * expected implementation is ONE aggregate query (or a small, fixed number
   * of them) — never one query per show/episode/movie (no N+1, same priority
   * as the "aggregated progress/library read has no N+1" block above).
   * ============================================================================
   */
  describe('readStats aggregation (E6 tranche 1 — personal viewing statistics)', () => {
    it('counts and sums watched episodes/shows and completed movies for the caller only', async () => {
      const user = await createUser('stats-main@arcatv.test');

      const showA = await prisma.show.create({ data: { tmdbId: 9400, title: 'Stats Show A' } });
      const seasonA = await prisma.season.create({ data: { showId: showA.id, seasonNumber: 1 } });
      const showAEp1 = await prisma.episode.create({
        data: { seasonId: seasonA.id, episodeNumber: 1, runtimeMinutes: 30 },
      });
      const showAEp2 = await prisma.episode.create({
        data: { seasonId: seasonA.id, episodeNumber: 2, runtimeMinutes: 45 },
      });
      const showAEp3 = await prisma.episode.create({
        data: { seasonId: seasonA.id, episodeNumber: 3, runtimeMinutes: null },
      });

      const showB = await prisma.show.create({ data: { tmdbId: 9401, title: 'Stats Show B' } });
      const seasonB = await prisma.season.create({ data: { showId: showB.id, seasonNumber: 1 } });
      // Episode 1 of show B is created but deliberately never watched below —
      // proves an unwatched episode's runtime is excluded from the sum.
      await prisma.episode.create({
        data: { seasonId: seasonB.id, episodeNumber: 1, runtimeMinutes: 20 },
      });
      const showBEp2 = await prisma.episode.create({
        data: { seasonId: seasonB.id, episodeNumber: 2, runtimeMinutes: 25 },
      });

      const showC = await prisma.show.create({ data: { tmdbId: 9402, title: 'Stats Show C (untouched)' } });
      const seasonC = await prisma.season.create({ data: { showId: showC.id, seasonNumber: 1 } });
      await prisma.episode.create({ data: { seasonId: seasonC.id, episodeNumber: 1, runtimeMinutes: 50 } });

      // Every episode of show A gets watched, only the SECOND episode of show
      // B gets watched, and show C is never touched at all.
      await repository.markEpisodeWatched({ userId: user.id, episodeId: showAEp1.id, watchedAt: new Date() });
      await repository.markEpisodeWatched({ userId: user.id, episodeId: showAEp2.id, watchedAt: new Date() });
      await repository.markEpisodeWatched({ userId: user.id, episodeId: showAEp3.id, watchedAt: new Date() });
      await repository.markEpisodeWatched({ userId: user.id, episodeId: showBEp2.id, watchedAt: new Date() });

      const movie1 = await prisma.movie.create({
        data: { tmdbId: 9403, title: 'Stats Movie 1', runtimeMinutes: 120 },
      });
      const movie2 = await prisma.movie.create({
        data: { tmdbId: 9404, title: 'Stats Movie 2 (null runtime)', runtimeMinutes: null },
      });
      const movie3 = await prisma.movie.create({
        data: { tmdbId: 9405, title: 'Stats Movie 3 (still watching)', runtimeMinutes: 90 },
      });

      await repository.createTrackedItem({ userId: user.id, movieId: movie1.id, status: TrackStatus.COMPLETED });
      await repository.createTrackedItem({ userId: user.id, movieId: movie2.id, status: TrackStatus.COMPLETED });
      await repository.createTrackedItem({ userId: user.id, movieId: movie3.id, status: TrackStatus.WATCHING });

      const stats = await repository.readStats(user.id);

      expect(stats).toEqual({
        watchedEpisodeCount: 4,
        watchedShowCount: 2,
        watchedMovieCount: 2,
        episodesRuntimeMinutes: 100,
        moviesRuntimeMinutes: 120,
      });
    });

    it("never counts another user's watched episodes or completed movies, even for a show/movie both users track", async () => {
      const userA = await createUser('stats-scope-a@arcatv.test');
      const userB = await createUser('stats-scope-b@arcatv.test');

      const sharedShow = await prisma.show.create({ data: { tmdbId: 9410, title: 'Stats Shared Show' } });
      const sharedSeason = await prisma.season.create({ data: { showId: sharedShow.id, seasonNumber: 1 } });
      const sharedEpisode = await prisma.episode.create({
        data: { seasonId: sharedSeason.id, episodeNumber: 1, runtimeMinutes: 40 },
      });

      const noiseShow = await prisma.show.create({ data: { tmdbId: 9411, title: 'Stats Noise Show (B only)' } });
      const noiseSeason = await prisma.season.create({ data: { showId: noiseShow.id, seasonNumber: 1 } });
      const noiseEpisode = await prisma.episode.create({
        data: { seasonId: noiseSeason.id, episodeNumber: 1, runtimeMinutes: 999 },
      });
      const noiseMovie = await prisma.movie.create({
        data: { tmdbId: 9412, title: 'Stats Noise Movie (B only)', runtimeMinutes: 999 },
      });

      // Both users watch the SAME shared episode; only B ever touches the
      // noise show/movie.
      await repository.markEpisodeWatched({ userId: userA.id, episodeId: sharedEpisode.id, watchedAt: new Date() });
      await repository.markEpisodeWatched({ userId: userB.id, episodeId: sharedEpisode.id, watchedAt: new Date() });
      await repository.markEpisodeWatched({ userId: userB.id, episodeId: noiseEpisode.id, watchedAt: new Date() });
      await repository.createTrackedItem({ userId: userB.id, movieId: noiseMovie.id, status: TrackStatus.COMPLETED });

      const statsA = await repository.readStats(userA.id);

      expect(statsA).toEqual({
        watchedEpisodeCount: 1,
        watchedShowCount: 1,
        watchedMovieCount: 0,
        episodesRuntimeMinutes: 40,
        moviesRuntimeMinutes: 0,
      });
    });

    it('returns all-zero stats for a user with no watched episodes and no completed movies', async () => {
      const user = await createUser('stats-empty@arcatv.test');

      const stats = await repository.readStats(user.id);

      expect(stats).toEqual({
        watchedEpisodeCount: 0,
        watchedShowCount: 0,
        watchedMovieCount: 0,
        episodesRuntimeMinutes: 0,
        moviesRuntimeMinutes: 0,
      });
    });
  });

  describe('findUpcomingEpisodes (E4 — "À venir" release calendar)', () => {
    const FROM = new Date('2026-07-13T10:00:00.000Z');

    it('returns only today-or-later episodes of the caller\'s tracked shows, soonest first', async () => {
      const user = await createUser('upcoming-main@arcatv.test');

      const show = await prisma.show.create({ data: { tmdbId: 9500, title: 'Upcoming Show', posterPath: '/p.jpg' } });
      const season = await prisma.season.create({ data: { showId: show.id, seasonNumber: 2 } });
      // Past episode — excluded.
      await prisma.episode.create({
        data: { seasonId: season.id, episodeNumber: 1, airDate: new Date('2026-07-01'), title: 'Past' },
      });
      // Airing exactly on FROM's date — included (boundary is inclusive).
      const today = await prisma.episode.create({
        data: { seasonId: season.id, episodeNumber: 2, airDate: new Date('2026-07-13'), title: 'Today' },
      });
      const later = await prisma.episode.create({
        data: { seasonId: season.id, episodeNumber: 3, airDate: new Date('2026-09-01'), title: 'Later' },
      });
      const soon = await prisma.episode.create({
        data: { seasonId: season.id, episodeNumber: 4, airDate: new Date('2026-08-01'), title: 'Soon' },
      });
      // No air date — excluded (unknown schedule).
      await prisma.episode.create({ data: { seasonId: season.id, episodeNumber: 5, airDate: null, title: 'TBA' } });

      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.WATCHING });

      const upcoming = await repository.findUpcomingEpisodes({ userId: user.id, from: FROM, limit: 50 });

      expect(upcoming.map((e) => e.episodeId)).toEqual([today.id, soon.id, later.id]);
      expect(upcoming[0]).toMatchObject({
        showTmdbId: 9500,
        showTitle: 'Upcoming Show',
        posterPath: '/p.jpg',
        seasonNumber: 2,
        episodeNumber: 2,
        title: 'Today',
      });
    });

    it('excludes episodes of DROPPED shows', async () => {
      const user = await createUser('upcoming-dropped@arcatv.test');
      const show = await prisma.show.create({ data: { tmdbId: 9501, title: 'Dropped Show' } });
      const season = await prisma.season.create({ data: { showId: show.id, seasonNumber: 1 } });
      await prisma.episode.create({
        data: { seasonId: season.id, episodeNumber: 1, airDate: new Date('2026-08-01') },
      });
      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.DROPPED });

      const upcoming = await repository.findUpcomingEpisodes({ userId: user.id, from: FROM, limit: 50 });

      expect(upcoming).toEqual([]);
    });

    it('never returns another user\'s upcoming episodes, even for a show both users track', async () => {
      const userA = await createUser('upcoming-scope-a@arcatv.test');
      const userB = await createUser('upcoming-scope-b@arcatv.test');

      const sharedShow = await prisma.show.create({ data: { tmdbId: 9502, title: 'Shared Upcoming' } });
      const sharedSeason = await prisma.season.create({ data: { showId: sharedShow.id, seasonNumber: 1 } });
      await prisma.episode.create({
        data: { seasonId: sharedSeason.id, episodeNumber: 1, airDate: new Date('2026-08-15') },
      });
      const bOnlyShow = await prisma.show.create({ data: { tmdbId: 9503, title: 'B-only Upcoming' } });
      const bOnlySeason = await prisma.season.create({ data: { showId: bOnlyShow.id, seasonNumber: 1 } });
      await prisma.episode.create({
        data: { seasonId: bOnlySeason.id, episodeNumber: 1, airDate: new Date('2026-08-20') },
      });

      await repository.createTrackedItem({ userId: userA.id, showId: sharedShow.id, status: TrackStatus.WATCHING });
      await repository.createTrackedItem({ userId: userB.id, showId: sharedShow.id, status: TrackStatus.WATCHING });
      await repository.createTrackedItem({ userId: userB.id, showId: bOnlyShow.id, status: TrackStatus.WATCHING });

      const upcomingA = await repository.findUpcomingEpisodes({ userId: userA.id, from: FROM, limit: 50 });

      expect(upcomingA.map((e) => e.showTmdbId)).toEqual([9502]);
    });

    it('never returns movies (they carry no episodes) and honours the limit', async () => {
      const user = await createUser('upcoming-limit@arcatv.test');

      const movie = await prisma.movie.create({ data: { tmdbId: 9504, title: 'Upcoming Movie' } });
      await repository.createTrackedItem({ userId: user.id, movieId: movie.id, status: TrackStatus.PLANNED });

      const show = await prisma.show.create({ data: { tmdbId: 9505, title: 'Limit Show' } });
      const season = await prisma.season.create({ data: { showId: show.id, seasonNumber: 1 } });
      for (let episodeNumber = 1; episodeNumber <= 5; episodeNumber += 1) {
        await prisma.episode.create({
          data: {
            seasonId: season.id,
            episodeNumber,
            airDate: new Date(`2026-08-0${episodeNumber}`),
          },
        });
      }
      await repository.createTrackedItem({ userId: user.id, showId: show.id, status: TrackStatus.WATCHING });

      const upcoming = await repository.findUpcomingEpisodes({ userId: user.id, from: FROM, limit: 3 });

      expect(upcoming).toHaveLength(3);
      expect(upcoming.every((e) => e.showTmdbId === 9505)).toBe(true);
      expect(upcoming.map((e) => e.episodeNumber)).toEqual([1, 2, 3]);
    });

    it('returns an empty array for a user tracking nothing upcoming', async () => {
      const user = await createUser('upcoming-empty@arcatv.test');

      const upcoming = await repository.findUpcomingEpisodes({ userId: user.id, from: FROM, limit: 50 });

      expect(upcoming).toEqual([]);
    });
  });
});

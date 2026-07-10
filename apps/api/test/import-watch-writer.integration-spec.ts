import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';

import { IMPORT_WATCH_WRITER } from '../src/import/application/ports/import-watch-writer.port.js';
import { PrismaImportWatchWriterRepository } from '../src/import/infrastructure/prisma-import-watch-writer.repository.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-c3 (import watch writer)
 * ============================================================================
 * Real Postgres, real repository, no mocks — same disposable-container
 * pattern as `apps/api/test/import-repositories.integration-spec.ts`: one
 * fresh container per file, `prisma migrate deploy` in `beforeAll`, every
 * test seeds its own distinct fixture data (no shared truncation between
 * tests).
 *
 * ----------------------------------------------------------------------------
 * WHY THIS IS A SEPARATE PORT, NOT A REUSE OF `tracking`'s port (R2 decision,
 * already validated by the user — restated here so the rationale travels with
 * the code):
 * ----------------------------------------------------------------------------
 * `apps/api/src/tracking/infrastructure/prisma-tracking.repository.ts`
 * already has a `markManyWatched(input: { userId, episodeIds: string[],
 * watchedAt: Date })` — but it takes exactly ONE `watchedAt` shared by every
 * episode in the batch (see that file's own doc comment: designed for
 * "MarkSeasonWatchedUseCase, MarkUpToEpisodeUseCase" — a user marking a
 * whole season watched RIGHT NOW, one timestamp for all of it). A TV Time
 * import batch is the opposite shape: potentially thousands of episodes,
 * each with ITS OWN historical `watchedAt` read from the export file. Forcing
 * the import pipeline through tracking's port would mean either (a) calling
 * it once per episode (defeats the whole point of a `createMany` batch —
 * exactly the N-sequential-upserts inefficiency that port's own doc comment
 * says it was changed to avoid), or (b) bulk-inserting via raw Prisma
 * anyway and never actually using the tracking port. So the `import` module
 * gets its own write port (`ImportWatchWriterPort`) with a per-item
 * `watchedAt`, and does NOT depend on `tracking`'s module at all — same
 * module-boundary discipline as `SeriesResolverPort` not depending on
 * `catalog`'s concrete classes.
 *
 * Two files to create:
 *
 *   // apps/api/src/import/application/ports/import-watch-writer.port.ts
 *   import type { TrackStatus } from '@bingelog/shared';
 *
 *   export interface ImportWatchWriterPort {
 *     markManyWatched(userId: string, watches: Array<{ episodeId: string; watchedAt: Date }>): Promise<void>;
 *     upsertTrackedShow(userId: string, showId: string, status: TrackStatus): Promise<void>;
 *   }
 *   export const IMPORT_WATCH_WRITER = Symbol('IMPORT_WATCH_WRITER');
 *
 *   // apps/api/src/import/infrastructure/prisma-import-watch-writer.repository.ts
 *   export class PrismaImportWatchWriterRepository implements ImportWatchWriterPort {
 *     constructor(prisma: PrismaService);
 *
 *     async markManyWatched(userId, watches): Promise<void> {
 *       if (watches.length === 0) return;
 *       await this.prisma.episodeWatch.createMany({
 *         data: watches.map((w) => ({ userId, episodeId: w.episodeId, watchedAt: w.watchedAt })),
 *         skipDuplicates: true,
 *       });
 *     }
 *
 *     async upsertTrackedShow(userId, showId, status): Promise<void> {
 *       await this.prisma.trackedItem.upsert({
 *         where: { userId_showId: { userId, showId } },
 *         create: { userId, showId, status },
 *         update: { status },
 *       });
 *     }
 *   }
 *
 * UNIQUE constraints these behaviors rely on (verified directly against
 * `apps/api/prisma/schema.prisma` — not assumed from memory):
 *   - `EpisodeWatch`: `@@unique([userId, episodeId])` (schema.prisma line
 *     ~220) — this is what makes `skipDuplicates: true` on `createMany`
 *     actually dedupe per (user, episode), and what backs Postgres's
 *     `ON CONFLICT DO NOTHING` Prisma compiles `skipDuplicates` down to.
 *     ALREADY EXISTS. No migration needed.
 *   - `TrackedItem`: `@@unique([userId, showId])` (schema.prisma line ~204)
 *     — backs the `upsert`'s `where: { userId_showId: ... }` compound-key
 *     lookup (same key name already used by
 *     `PrismaTrackingRepository.findTrackedItemByUserAndShow`). ALREADY
 *     EXISTS. No migration needed.
 *   No missing UNIQUE constraint was found for this tranche's scope.
 *
 * ----------------------------------------------------------------------------
 * RESPONSIBILITY SPLIT — "keep the oldest watchedAt" is NOT this writer's job
 * ----------------------------------------------------------------------------
 * The product intent ("if the same episode appears more than once across the
 * import with different watchedAt values, keep the OLDEST one") is
 * deliberately NOT implemented here. `markManyWatched` is a dumb, idempotent
 * batch insert: `skipDuplicates: true` means whichever row wins the race to
 * be inserted first for a given (userId, episodeId) — the FIRST one, since
 * `ON CONFLICT DO NOTHING` never overwrites — sticks, and every later
 * attempt for that same pair is silently skipped (already idempotent, not a
 * bug). What that means concretely:
 *   - On a FIRST call, if the `watches` array itself already contains two
 *     entries for the same `episodeId` with different `watchedAt`, Postgres
 *     evaluates the multi-row INSERT in order and the FIRST occurrence in
 *     that array wins — later ones in the SAME call are skipped too (the
 *     `ON CONFLICT DO NOTHING` target applies within a single statement, not
 *     just against pre-existing rows).
 *   - On a REPLAY (calling `markManyWatched` again later with a `watchedAt`
 *     for a pair that's already persisted), the existing row is left
 *     completely untouched — regardless of whether the new `watchedAt` is
 *     older or newer.
 *   THEREFORE: actually picking "the oldest watchedAt across duplicate CSV
 *   rows" is the T-c4 ORCHESTRATOR's responsibility — it must aggregate/dedupe
 *   the parsed `ImportItem`s (group by episode, keep `Math.min` of
 *   `watchedAt`) BEFORE ever calling `markManyWatched`, so that by the time
 *   this writer sees a batch, each `episodeId` appears at most once, already
 *   holding the value that should win. This spec only pins down the writer's
 *   half of the contract (idempotent skip-on-conflict); it deliberately does
 *   NOT assert "the older date is kept" as writer behavior, because the
 *   writer never compares the two dates at all — it only ever sees one or the
 *   other, whichever the caller handed it, and keeps whichever hit the table
 *   first.
 *
 * ----------------------------------------------------------------------------
 * `upsertTrackedShow` semantics — a REAL upsert, deliberately NOT
 * skip-on-conflict (contrast with `markManyWatched` above)
 * ----------------------------------------------------------------------------
 * `TrackedItem.status` represents the user's CURRENT follow status, not a
 * historical log entry (unlike `EpisodeWatch`, which is an append-only watch
 * history where the earliest real occurrence must never be silently
 * overwritten by a later import run). So last-write-wins is the CORRECT
 * semantics here: calling `upsertTrackedShow` a second time with a different
 * `status` updates the existing row in place. This mirrors
 * `PrismaTrackingRepository.updateTrackedItemStatus` (tracking module) doing
 * a plain field overwrite, and is consistent with there being exactly ONE
 * `TrackedItem` row per (userId, showId) — enforced by the same
 * `@@unique([userId, showId])` constraint mark-many-watched's sibling method
 * relies on for its own `where` clause.
 * ============================================================================
 *
 * ============================================================================
 * ADDENDUM — tranche T-d3 (import writers: tracked movie + favorite série)
 * ============================================================================
 * This tranche EXTENDS `ImportWatchWriterPort` with a THIRD method,
 * `upsertTrackedMovie`, tested below in its own `describe` block
 * (`upsertTrackedMovie — idempotent create-or-update, one row per (userId,
 * movieId)`). `markManyWatched` and `upsertTrackedShow` are UNCHANGED — the
 * new tests are purely additive.
 *
 * Extend `ImportWatchWriterPort`
 * (apps/api/src/import/application/ports/import-watch-writer.port.ts) to:
 *
 *   export interface ImportWatchWriterPort {
 *     markManyWatched(userId: string, watches: Array<{ episodeId: string; watchedAt: Date }>): Promise<void>;
 *     upsertTrackedShow(userId: string, showId: string, status: TrackStatus): Promise<void>;
 *     upsertTrackedMovie(userId: string, movieId: string, status: TrackStatus): Promise<void>;
 *   }
 *
 * And `PrismaImportWatchWriterRepository`
 * (apps/api/src/import/infrastructure/prisma-import-watch-writer.repository.ts):
 *
 *   async upsertTrackedMovie(userId: string, movieId: string, status: TrackStatus): Promise<void> {
 *     await this.prisma.trackedItem.upsert({
 *       where: { userId_movieId: { userId, movieId } },
 *       create: { userId, movieId, status },
 *       update: { status },
 *     });
 *   }
 *
 * Exact same shape and exact same rationale as `upsertTrackedShow` above —
 * `TrackedItem.status` is the user's CURRENT follow status (not a history
 * log) whether the tracked item is a show or a movie, so a real
 * last-write-wins `upsert` (NOT `skipDuplicates`) is correct here too.
 *
 * UNIQUE constraint relied on (verified directly against
 * `apps/api/prisma/schema.prisma`, `TrackedItem` model): `@@unique([userId,
 * movieId])` — Prisma compiles this compound-key name to `userId_movieId`
 * (same naming convention as `userId_showId` used by `upsertTrackedShow`).
 * ALREADY EXISTS on the model (alongside `@@unique([userId, showId])`) — NO
 * MIGRATION NEEDED for this tranche.
 *
 * Schema note (do not "fix" this, it is intentional): `TrackedItem.showId`
 * and `TrackedItem.movieId` are both nullable, and the model's own doc
 * comment states they are mutually exclusive — "exactly one set" — enforced
 * by a hand-written CHECK constraint (not expressible in Prisma's schema
 * language yet). The tests below therefore only ever set `movieId` (never
 * both `showId` and `movieId`), producing a movie-only `TrackedItem`, mirroring
 * how `upsertTrackedShow`'s own tests only ever set `showId`.
 * ============================================================================
 */
describe('import watch writer (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let writer: PrismaImportWatchWriterRepository;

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
    // import-repositories.integration-spec.ts).
    writer = new PrismaImportWatchWriterRepository(prisma as unknown as PrismaService);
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
   * Fixture helper: creates a Show + one Season + N Episodes directly via
   * Prisma (bypassing the writer under test, and bypassing the `catalog`
   * module entirely) so tests have real UUIDs satisfying `EpisodeWatch`'s
   * `episodeId` FK (`onDelete: Cascade` to `episodes.id`, schema.prisma).
   * `tmdbId` is deliberately unique per call (via `tmdbIdSeed`) to avoid
   * colliding with `Show.tmdbId`'s own `@unique` constraint across tests in
   * this file.
   */
  async function createShowWithEpisodes(tmdbIdSeed: number, episodeCount: number) {
    const show = await prisma.show.create({
      data: { tmdbId: tmdbIdSeed, title: `Fixture Show ${tmdbIdSeed}` },
    });
    const season = await prisma.season.create({
      data: { showId: show.id, seasonNumber: 1 },
    });
    const episodes = [];
    for (let episodeNumber = 1; episodeNumber <= episodeCount; episodeNumber += 1) {
      episodes.push(
        await prisma.episode.create({
          data: { seasonId: season.id, episodeNumber },
        }),
      );
    }
    return { show, season, episodes };
  }

  /**
   * Fixture helper for the T-d3 `upsertTrackedMovie` tests: creates a Movie
   * directly via Prisma (bypassing the writer under test, and bypassing the
   * `catalog` module entirely) so tests have a real UUID satisfying
   * `TrackedItem.movieId`'s FK (`onDelete: Cascade` to `movies.id`,
   * schema.prisma). `tmdbId` is deliberately unique per call (via
   * `tmdbIdSeed`) to avoid colliding with `Movie.tmdbId`'s own `@unique`
   * constraint across tests in this file.
   */
  async function createMovie(tmdbIdSeed: number) {
    return prisma.movie.create({
      data: { tmdbId: tmdbIdSeed, title: `Fixture Movie ${tmdbIdSeed}` },
    });
  }

  describe('markManyWatched — persists each row with its OWN watchedAt', () => {
    it('persists two episode watches with two DIFFERENT watchedAt values, per-row (not one shared timestamp)', async () => {
      const user = await createUser('watch-writer-per-row@bingelog.test');
      const { episodes } = await createShowWithEpisodes(900001, 2);
      const [episodeA, episodeB] = episodes;
      if (episodeA === undefined || episodeB === undefined) {
        throw new Error('fixture invariant: expected exactly 2 episodes');
      }
      const watchedAtA = new Date('2018-03-01T10:00:00.000Z');
      const watchedAtB = new Date('2021-11-20T22:15:00.000Z');

      await writer.markManyWatched(user.id, [
        { episodeId: episodeA.id, watchedAt: watchedAtA },
        { episodeId: episodeB.id, watchedAt: watchedAtB },
      ]);

      const rows = await prisma.episodeWatch.findMany({
        where: { userId: user.id },
        orderBy: { episodeId: 'asc' },
      });
      expect(rows).toHaveLength(2);
      const rowA = rows.find((row) => row.episodeId === episodeA.id);
      const rowB = rows.find((row) => row.episodeId === episodeB.id);
      expect(rowA?.watchedAt.toISOString()).toBe(watchedAtA.toISOString());
      expect(rowB?.watchedAt.toISOString()).toBe(watchedAtB.toISOString());
    });

    it('supports being called with an empty array without error and without persisting anything', async () => {
      const user = await createUser('watch-writer-empty@bingelog.test');

      await expect(writer.markManyWatched(user.id, [])).resolves.toBeUndefined();

      await expect(prisma.episodeWatch.count({ where: { userId: user.id } })).resolves.toBe(0);
    });
  });

  describe('markManyWatched — idempotence (skipDuplicates, the writer never compares dates)', () => {
    it('replaying the EXACT SAME batch a second time does not error and does not duplicate rows', async () => {
      const user = await createUser('watch-writer-replay-same@bingelog.test');
      const { episodes } = await createShowWithEpisodes(900002, 1);
      const [episode] = episodes;
      if (episode === undefined) {
        throw new Error('fixture invariant: expected exactly 1 episode');
      }
      const watchedAt = new Date('2019-06-15T08:00:00.000Z');
      const batch = [{ episodeId: episode.id, watchedAt }];

      await writer.markManyWatched(user.id, batch);
      await expect(writer.markManyWatched(user.id, batch)).resolves.toBeUndefined();

      await expect(
        prisma.episodeWatch.count({ where: { userId: user.id, episodeId: episode.id } }),
      ).resolves.toBe(1);
    });

    it('replaying with a DIFFERENT (later) watchedAt for an already-persisted (userId, episodeId) leaves the ORIGINAL row untouched — the writer never overwrites on conflict', async () => {
      const user = await createUser('watch-writer-replay-different-date@bingelog.test');
      const { episodes } = await createShowWithEpisodes(900003, 1);
      const [episode] = episodes;
      if (episode === undefined) {
        throw new Error('fixture invariant: expected exactly 1 episode');
      }
      const originalWatchedAt = new Date('2017-01-01T00:00:00.000Z');
      const laterWatchedAt = new Date('2023-05-05T00:00:00.000Z');

      await writer.markManyWatched(user.id, [{ episodeId: episode.id, watchedAt: originalWatchedAt }]);
      await writer.markManyWatched(user.id, [{ episodeId: episode.id, watchedAt: laterWatchedAt }]);

      const row = await prisma.episodeWatch.findUniqueOrThrow({
        where: { userId_episodeId: { userId: user.id, episodeId: episode.id } },
      });
      expect(row.watchedAt.toISOString()).toBe(originalWatchedAt.toISOString());
      // NOTE: this is NOT "keep the oldest" logic living in the writer — it
      // is a side effect of skipDuplicates always keeping whichever row hit
      // the table FIRST, regardless of which date is chronologically
      // earlier. See this file's header NOTE ("RESPONSIBILITY SPLIT")
      // — deliberately keeping the oldest watchedAt when the SOURCE DATA
      // itself has duplicates with different dates is the T-c4
      // orchestrator's job (dedupe before calling this writer), not this
      // method's.
    });

    it('a single batch containing two entries for the SAME episodeId with different watchedAt values persists only ONE row (intra-batch ON CONFLICT DO NOTHING)', async () => {
      const user = await createUser('watch-writer-intra-batch-dup@bingelog.test');
      const { episodes } = await createShowWithEpisodes(900004, 1);
      const [episode] = episodes;
      if (episode === undefined) {
        throw new Error('fixture invariant: expected exactly 1 episode');
      }
      const firstInArray = new Date('2016-02-02T00:00:00.000Z');
      const secondInArray = new Date('2020-09-09T00:00:00.000Z');

      await writer.markManyWatched(user.id, [
        { episodeId: episode.id, watchedAt: firstInArray },
        { episodeId: episode.id, watchedAt: secondInArray },
      ]);

      const rows = await prisma.episodeWatch.findMany({ where: { userId: user.id, episodeId: episode.id } });
      expect(rows).toHaveLength(1);
    });
  });

  describe('markManyWatched — isolation (scoped by userId)', () => {
    it('marking episodes watched for user A never creates or affects any row for user B', async () => {
      const userA = await createUser('watch-writer-isolation-a@bingelog.test');
      const userB = await createUser('watch-writer-isolation-b@bingelog.test');
      const { episodes } = await createShowWithEpisodes(900005, 1);
      const [episode] = episodes;
      if (episode === undefined) {
        throw new Error('fixture invariant: expected exactly 1 episode');
      }

      await writer.markManyWatched(userA.id, [{ episodeId: episode.id, watchedAt: new Date('2020-01-01T00:00:00.000Z') }]);

      await expect(
        prisma.episodeWatch.count({ where: { userId: userB.id, episodeId: episode.id } }),
      ).resolves.toBe(0);
      await expect(
        prisma.episodeWatch.count({ where: { userId: userA.id, episodeId: episode.id } }),
      ).resolves.toBe(1);
    });

    it('the SAME episode can be independently marked watched by TWO DIFFERENT users, each with their own watchedAt', async () => {
      const userA = await createUser('watch-writer-isolation-shared-episode-a@bingelog.test');
      const userB = await createUser('watch-writer-isolation-shared-episode-b@bingelog.test');
      const { episodes } = await createShowWithEpisodes(900006, 1);
      const [episode] = episodes;
      if (episode === undefined) {
        throw new Error('fixture invariant: expected exactly 1 episode');
      }
      const watchedAtA = new Date('2015-04-04T00:00:00.000Z');
      const watchedAtB = new Date('2022-08-08T00:00:00.000Z');

      await writer.markManyWatched(userA.id, [{ episodeId: episode.id, watchedAt: watchedAtA }]);
      await writer.markManyWatched(userB.id, [{ episodeId: episode.id, watchedAt: watchedAtB }]);

      const rowA = await prisma.episodeWatch.findUniqueOrThrow({
        where: { userId_episodeId: { userId: userA.id, episodeId: episode.id } },
      });
      const rowB = await prisma.episodeWatch.findUniqueOrThrow({
        where: { userId_episodeId: { userId: userB.id, episodeId: episode.id } },
      });
      expect(rowA.watchedAt.toISOString()).toBe(watchedAtA.toISOString());
      expect(rowB.watchedAt.toISOString()).toBe(watchedAtB.toISOString());
    });
  });

  describe('upsertTrackedShow — idempotent create-or-update, one row per (userId, showId)', () => {
    it('creates a new TrackedItem with the given status when none exists yet', async () => {
      const user = await createUser('watch-writer-upsert-create@bingelog.test');
      const { show } = await createShowWithEpisodes(900007, 0);

      await writer.upsertTrackedShow(user.id, show.id, 'WATCHING');

      const row = await prisma.trackedItem.findUniqueOrThrow({
        where: { userId_showId: { userId: user.id, showId: show.id } },
      });
      expect(row.status).toBe('WATCHING');
      expect(row.movieId).toBeNull();
    });

    it('re-upserting with the SAME status is idempotent — still exactly one row', async () => {
      const user = await createUser('watch-writer-upsert-idempotent@bingelog.test');
      const { show } = await createShowWithEpisodes(900008, 0);

      await writer.upsertTrackedShow(user.id, show.id, 'PLANNED');
      await writer.upsertTrackedShow(user.id, show.id, 'PLANNED');

      const rows = await prisma.trackedItem.findMany({ where: { userId: user.id, showId: show.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.status).toBe('PLANNED');
    });

    it('re-upserting with a DIFFERENT status updates the existing row in place (last-write-wins — current status, not a history log)', async () => {
      const user = await createUser('watch-writer-upsert-status-change@bingelog.test');
      const { show } = await createShowWithEpisodes(900009, 0);

      await writer.upsertTrackedShow(user.id, show.id, 'WATCHING');
      await writer.upsertTrackedShow(user.id, show.id, 'PAUSED');

      const rows = await prisma.trackedItem.findMany({ where: { userId: user.id, showId: show.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.status).toBe('PAUSED');
    });

    it('is scoped by userId — two different users tracking the SAME show each get their own TrackedItem row', async () => {
      const userA = await createUser('watch-writer-upsert-isolation-a@bingelog.test');
      const userB = await createUser('watch-writer-upsert-isolation-b@bingelog.test');
      const { show } = await createShowWithEpisodes(900010, 0);

      await writer.upsertTrackedShow(userA.id, show.id, 'WATCHING');
      await writer.upsertTrackedShow(userB.id, show.id, 'PAUSED');

      const rowA = await prisma.trackedItem.findUniqueOrThrow({
        where: { userId_showId: { userId: userA.id, showId: show.id } },
      });
      const rowB = await prisma.trackedItem.findUniqueOrThrow({
        where: { userId_showId: { userId: userB.id, showId: show.id } },
      });
      expect(rowA.status).toBe('WATCHING');
      expect(rowB.status).toBe('PAUSED');
    });
  });

  // T-d3 (RED): `upsertTrackedMovie` does not exist on `ImportWatchWriterPort`
  // / `PrismaImportWatchWriterRepository` yet — see the "ADDENDUM — tranche
  // T-d3" NOTE at the top of this file. Until the Green-phase developer adds
  // it, this whole file fails to type-check (ts-jest surfaces that as every
  // test in the file failing), which is the expected Red state.
  describe('upsertTrackedMovie — idempotent create-or-update, one row per (userId, movieId)', () => {
    it('creates a new TrackedItem with the given status when none exists yet', async () => {
      const user = await createUser('watch-writer-upsert-movie-create@bingelog.test');
      const movie = await createMovie(910001);

      await writer.upsertTrackedMovie(user.id, movie.id, 'COMPLETED');

      const row = await prisma.trackedItem.findUniqueOrThrow({
        where: { userId_movieId: { userId: user.id, movieId: movie.id } },
      });
      expect(row.status).toBe('COMPLETED');
      // show XOR movie (TrackedItem doc comment / hand-written CHECK
      // constraint, schema.prisma): a movie-only tracked item must leave
      // `showId` null.
      expect(row.showId).toBeNull();
    });

    it('re-upserting with the SAME status is idempotent — still exactly one row', async () => {
      const user = await createUser('watch-writer-upsert-movie-idempotent@bingelog.test');
      const movie = await createMovie(910002);

      await writer.upsertTrackedMovie(user.id, movie.id, 'PLANNED');
      await writer.upsertTrackedMovie(user.id, movie.id, 'PLANNED');

      const rows = await prisma.trackedItem.findMany({ where: { userId: user.id, movieId: movie.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.status).toBe('PLANNED');
    });

    it('re-upserting with a DIFFERENT status updates the existing row in place (last-write-wins — current status, not a history log)', async () => {
      const user = await createUser('watch-writer-upsert-movie-status-change@bingelog.test');
      const movie = await createMovie(910003);

      await writer.upsertTrackedMovie(user.id, movie.id, 'WATCHING');
      await writer.upsertTrackedMovie(user.id, movie.id, 'COMPLETED');

      const rows = await prisma.trackedItem.findMany({ where: { userId: user.id, movieId: movie.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.status).toBe('COMPLETED');
    });

    it('is scoped by userId — two different users tracking the SAME movie each get their own TrackedItem row', async () => {
      const userA = await createUser('watch-writer-upsert-movie-isolation-a@bingelog.test');
      const userB = await createUser('watch-writer-upsert-movie-isolation-b@bingelog.test');
      const movie = await createMovie(910004);

      await writer.upsertTrackedMovie(userA.id, movie.id, 'WATCHING');
      await writer.upsertTrackedMovie(userB.id, movie.id, 'DROPPED');

      const rowA = await prisma.trackedItem.findUniqueOrThrow({
        where: { userId_movieId: { userId: userA.id, movieId: movie.id } },
      });
      const rowB = await prisma.trackedItem.findUniqueOrThrow({
        where: { userId_movieId: { userId: userB.id, movieId: movie.id } },
      });
      expect(rowA.status).toBe('WATCHING');
      expect(rowB.status).toBe('DROPPED');

      // Isolation must hold in both directions: user A tracking the movie
      // must not have created (or leaked into) a row for user B, and vice
      // versa — already implied by the two `findUniqueOrThrow` calls above
      // succeeding independently, made explicit here for readability.
      await expect(
        prisma.trackedItem.count({ where: { userId: userA.id, movieId: movie.id } }),
      ).resolves.toBe(1);
      await expect(
        prisma.trackedItem.count({ where: { userId: userB.id, movieId: movie.id } }),
      ).resolves.toBe(1);
    });
  });

  describe('DI token', () => {
    it('IMPORT_WATCH_WRITER is a defined symbol', () => {
      expect(typeof IMPORT_WATCH_WRITER).toBe('symbol');
    });
  });

  /**
   * ============================================================================
   * T-f3 ADDENDUM — "Préconditions de fiabilité (repository layer)" —
   * batch borné pour markManyWatched
   * ============================================================================
   * `markManyWatched`'s single `createMany` call currently sends the WHOLE
   * `watches` array in one INSERT statement. A real TV Time export can carry
   * tens of thousands of watched episodes for one user — one unbounded
   * `createMany` risks hitting Postgres's own parameter-count ceiling
   * (65535 bind parameters per statement; each row here binds 3 params —
   * userId, episodeId, watchedAt — so the hard ceiling is ~21845 rows) and,
   * short of that limit, still means one giant, slow, hard-to-retry
   * statement instead of resumable, boundedly-sized chunks.
   *
   * NOTE FOR THE GREEN-PHASE DEVELOPER:
   *
   * 1) Add a module-level constant to
   *    `infrastructure/prisma-import-watch-writer.repository.ts`:
   *
   *      const WATCH_INSERT_BATCH_SIZE = 1000;
   *
   * 2) `markManyWatched` chunks `watches` into slices of
   *    `WATCH_INSERT_BATCH_SIZE` and issues one `createMany({ skipDuplicates:
   *    true })` PER CHUNK, sequentially (awaited one after another — NOT
   *    `Promise.all`, to avoid opening `watches.length / 1000` concurrent
   *    connections against the pool for one logical call):
   *
   *      async markManyWatched(userId: string, watches: Array<{ episodeId: string; watchedAt: Date }>): Promise<void> {
   *        for (let offset = 0; offset < watches.length; offset += WATCH_INSERT_BATCH_SIZE) {
   *          const chunk = watches.slice(offset, offset + WATCH_INSERT_BATCH_SIZE);
   *          if (chunk.length === 0) continue;
   *          await this.prisma.episodeWatch.createMany({
   *            data: chunk.map((watch) => ({ userId, episodeId: watch.episodeId, watchedAt: watch.watchedAt })),
   *            skipDuplicates: true,
   *          });
   *        }
   *      }
   *
   *    This is a PURE implementation-detail change — `ImportWatchWriterPort`
   *    itself is UNCHANGED (still `markManyWatched(userId, watches):
   *    Promise<void>`), and every existing test above (per-row watchedAt,
   *    idempotence, isolation) must keep passing unmodified: chunking must be
   *    completely invisible to callers. `skipDuplicates: true` and the
   *    per-row `watchedAt` (never one shared timestamp) both still apply
   *    WITHIN each chunk exactly as they did for the single unbounded call —
   *    chunking only changes how many `createMany` round-trips are issued,
   *    never which rows end up persisted.
   *
   * 3) Whether `WATCH_INSERT_BATCH_SIZE` is exported from the file or kept
   *    module-private is the Green-phase developer's call — the tests below
   *    deliberately only assert OBSERVABLE behavior (final row count,
   *    per-row watchedAt, idempotence across a payload spanning multiple
   *    chunks), never the constant's value or the number of `createMany`
   *    calls issued, so either choice satisfies this spec.
   * ============================================================================
   */
  describe('markManyWatched — batched inserts for payloads larger than one chunk (T-f3, WATCH_INSERT_BATCH_SIZE)', () => {
    /**
     * Bulk episode fixture via `createMany` (NOT the single-row-per-await
     * `createShowWithEpisodes` helper above) — creating 2500+ rows one
     * sequential `await` at a time would make this spec unreasonably slow.
     * `tmdbId` is deliberately unique per call (via `tmdbIdSeed`) to avoid
     * colliding with `Show.tmdbId`'s own `@unique` constraint across tests
     * in this file.
     */
    async function createShowWithManyEpisodes(tmdbIdSeed: number, episodeCount: number) {
      const show = await prisma.show.create({
        data: { tmdbId: tmdbIdSeed, title: `Fixture Show ${tmdbIdSeed}` },
      });
      const season = await prisma.season.create({
        data: { showId: show.id, seasonNumber: 1 },
      });
      await prisma.episode.createMany({
        data: Array.from({ length: episodeCount }, (_unused, index) => ({
          seasonId: season.id,
          episodeNumber: index + 1,
        })),
      });
      const episodes = await prisma.episode.findMany({
        where: { seasonId: season.id },
        orderBy: { episodeNumber: 'asc' },
      });
      return { show, season, episodes };
    }

    it('persists ALL rows of a batch exceeding WATCH_INSERT_BATCH_SIZE (2500 watches spanning 3 chunks of 1000/1000/500), each with its own watchedAt', async () => {
      const user = await createUser('watch-writer-batch-large@bingelog.test');
      const { episodes } = await createShowWithManyEpisodes(950001, 2500);
      const baseTime = new Date('2010-01-01T00:00:00.000Z').getTime();
      const watches = episodes.map((episode, index) => ({
        episodeId: episode.id,
        // One second apart, strictly increasing — lets us assert per-row
        // watchedAt survives chunking at (and across) chunk boundaries.
        watchedAt: new Date(baseTime + index * 1000),
      }));

      await writer.markManyWatched(user.id, watches);

      await expect(prisma.episodeWatch.count({ where: { userId: user.id } })).resolves.toBe(2500);
      // Spot-check rows AT the expected chunk boundaries (0, 999/1000,
      // 1999/2000, and the very last row) — this is exactly where an
      // off-by-one chunking bug (a dropped or duplicated row at a slice
      // edge) would surface.
      const boundaryIndexes = [0, 999, 1000, 1999, 2000, 2499];
      for (const index of boundaryIndexes) {
        const episode = watches[index];
        if (episode === undefined) {
          throw new Error(`fixture invariant: expected a watch at index ${index}`);
        }
        const row = await prisma.episodeWatch.findUniqueOrThrow({
          where: { userId_episodeId: { userId: user.id, episodeId: episode.episodeId } },
        });
        expect(row.watchedAt.toISOString()).toBe(episode.watchedAt.toISOString());
      }
    });

    it('replaying the EXACT SAME >2000-row batch a second time stays idempotent — no duplicate rows across any chunk', async () => {
      const user = await createUser('watch-writer-batch-large-replay@bingelog.test');
      const { episodes } = await createShowWithManyEpisodes(950002, 2200);
      const baseTime = new Date('2012-06-01T00:00:00.000Z').getTime();
      const watches = episodes.map((episode, index) => ({
        episodeId: episode.id,
        watchedAt: new Date(baseTime + index * 1000),
      }));

      await writer.markManyWatched(user.id, watches);
      await expect(writer.markManyWatched(user.id, watches)).resolves.toBeUndefined();

      await expect(prisma.episodeWatch.count({ where: { userId: user.id } })).resolves.toBe(2200);
    });
  });
});

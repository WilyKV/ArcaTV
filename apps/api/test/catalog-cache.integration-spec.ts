import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';

import { PrismaCatalogCacheRepository } from '../src/catalog/infrastructure/prisma-catalog-cache.repository.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';

const apiRootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Real Postgres, real repository, no mocks — verifies the two properties a
 * unit test cannot: idempotent upserts actually stay idempotent against the
 * DB's unique constraints (tmdbId on Show/Movie; [showId, seasonNumber] on
 * Season; [seasonId, episodeNumber] on Episode — InitialPrompt.md §8), and
 * external-id lookups (tvdbId/imdbId/tmdbId) hit the same row a prior upsert
 * created. Follows the same pattern as
 * apps/api/test/prisma-constraints.integration-spec.ts: a disposable
 * Postgres container per file, `prisma migrate deploy` run once in
 * `beforeAll`, no shared fixture, no HTTP layer involved (this exercises the
 * repository directly, not a controller).
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   interface CachedShowRecord {
 *     id: string; tmdbId: number; tvdbId: number | null; imdbId: string | null; title: string;
 *   }
 *   interface CachedMovieRecord { id: string; tmdbId: number; imdbId: string | null; title: string }
 *
 *   class PrismaCatalogCacheRepository {
 *     constructor(prisma: PrismaService);
 *
 *     upsertShow(input: {
 *       tmdbId: number; tvdbId?: number | null; imdbId?: string | null; title: string;
 *       originalTitle?: string | null; overview?: string | null; posterPath?: string | null;
 *       firstAirDate?: Date | null;
 *     }): Promise<CachedShowRecord>;
 *
 *     upsertMovie(input: {
 *       tmdbId: number; imdbId?: string | null; title: string; originalTitle?: string | null;
 *       overview?: string | null; posterPath?: string | null; releaseDate?: Date | null;
 *       runtimeMinutes?: number | null;
 *     }): Promise<CachedMovieRecord>;

 *     upsertSeason(input: {
 *       showId: string; seasonNumber: number; tmdbId?: number | null; title?: string | null;
 *       overview?: string | null; posterPath?: string | null; airDate?: Date | null;
 *     }): Promise<{ id: string }>;
 *
 *     upsertEpisode(input: {
 *       seasonId: string; episodeNumber: number; tmdbId?: number | null; title?: string | null;
 *       overview?: string | null; airDate?: Date | null; runtimeMinutes?: number | null;
 *     }): Promise<{ id: string }>;
 *
 *     findShowByTmdbId(tmdbId: number): Promise<CachedShowRecord | null>;
 *     findShowByTvdbId(tvdbId: number): Promise<CachedShowRecord | null>;
 *     findShowByImdbId(imdbId: string): Promise<CachedShowRecord | null>;
 *     findMovieByTmdbId(tmdbId: number): Promise<CachedMovieRecord | null>;
 *     findMovieByImdbId(imdbId: string): Promise<CachedMovieRecord | null>;
 *   }
 */
describe('catalog cache repository (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaClient;
  let repository: PrismaCatalogCacheRepository;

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

    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();

    // `PrismaService` is just `PrismaClient` plus Nest lifecycle hooks this
    // repository-only test never triggers — a plain `PrismaClient` connected
    // to the test container is structurally compatible.
    repository = new PrismaCatalogCacheRepository(prisma as unknown as PrismaService);
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  describe('upsertShow — idempotence by tmdbId', () => {
    it('creates a new Show row on the first upsert', async () => {
      const result = await repository.upsertShow({ tmdbId: 1399, title: 'Game of Thrones' });

      expect(result.tmdbId).toBe(1399);
      await expect(prisma.show.count({ where: { tmdbId: 1399 } })).resolves.toBe(1);
    });

    it('updates the SAME row (no duplicate) when upserting the same tmdbId again with different data', async () => {
      const first = await repository.upsertShow({ tmdbId: 2000, title: 'Original Title' });

      const second = await repository.upsertShow({ tmdbId: 2000, title: 'Corrected Title' });

      expect(second.id).toBe(first.id);
      await expect(prisma.show.count({ where: { tmdbId: 2000 } })).resolves.toBe(1);
      const row = await prisma.show.findUniqueOrThrow({ where: { tmdbId: 2000 } });
      expect(row.title).toBe('Corrected Title');
    });
  });

  describe('upsertMovie — idempotence by tmdbId', () => {
    it('updates the SAME row (no duplicate) when upserting the same tmdbId twice', async () => {
      const first = await repository.upsertMovie({ tmdbId: 3000, title: 'Dune' });

      const second = await repository.upsertMovie({ tmdbId: 3000, title: 'Dune (2021)' });

      expect(second.id).toBe(first.id);
      await expect(prisma.movie.count({ where: { tmdbId: 3000 } })).resolves.toBe(1);
    });
  });

  describe('upsertSeason — idempotence by [showId, seasonNumber]', () => {
    it('updates the SAME row (no duplicate) when upserting the same [showId, seasonNumber] twice', async () => {
      const show = await repository.upsertShow({ tmdbId: 4000, title: 'Some Show' });

      const first = await repository.upsertSeason({ showId: show.id, seasonNumber: 1, title: 'Season One' });
      const second = await repository.upsertSeason({
        showId: show.id,
        seasonNumber: 1,
        title: 'Season One (renamed)',
      });

      expect(second.id).toBe(first.id);
      await expect(
        prisma.season.count({ where: { showId: show.id, seasonNumber: 1 } }),
      ).resolves.toBe(1);
    });
  });

  describe('upsertEpisode — idempotence by [seasonId, episodeNumber]', () => {
    it('updates the SAME row (no duplicate) when upserting the same [seasonId, episodeNumber] twice', async () => {
      const show = await repository.upsertShow({ tmdbId: 5000, title: 'Another Show' });
      const season = await repository.upsertSeason({ showId: show.id, seasonNumber: 1 });

      const first = await repository.upsertEpisode({
        seasonId: season.id,
        episodeNumber: 1,
        title: 'Pilot',
      });
      const second = await repository.upsertEpisode({
        seasonId: season.id,
        episodeNumber: 1,
        title: 'Pilot (renamed)',
      });

      expect(second.id).toBe(first.id);
      await expect(
        prisma.episode.count({ where: { seasonId: season.id, episodeNumber: 1 } }),
      ).resolves.toBe(1);
    });
  });

  describe('external-id lookups', () => {
    it('finds a show by tmdbId, tvdbId, and imdbId — all resolving to the same row', async () => {
      const created = await repository.upsertShow({
        tmdbId: 6000,
        tvdbId: 121361,
        imdbId: 'tt0944947',
        title: 'Game of Thrones',
      });

      const byTmdbId = await repository.findShowByTmdbId(6000);
      const byTvdbId = await repository.findShowByTvdbId(121361);
      const byImdbId = await repository.findShowByImdbId('tt0944947');

      expect(byTmdbId?.id).toBe(created.id);
      expect(byTvdbId?.id).toBe(created.id);
      expect(byImdbId?.id).toBe(created.id);
    });

    it('finds a movie by tmdbId and imdbId', async () => {
      const created = await repository.upsertMovie({
        tmdbId: 7000,
        imdbId: 'tt1160419',
        title: 'Dune',
      });

      const byTmdbId = await repository.findMovieByTmdbId(7000);
      const byImdbId = await repository.findMovieByImdbId('tt1160419');

      expect(byTmdbId?.id).toBe(created.id);
      expect(byImdbId?.id).toBe(created.id);
    });

    it('returns null for an external id that matches nothing', async () => {
      await expect(repository.findShowByTvdbId(987654321)).resolves.toBeNull();
      await expect(repository.findMovieByImdbId('tt9999999')).resolves.toBeNull();
    });
  });

  /**
   * ==========================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — CATALOG PREREQUISITE FOR `ratings`
   * ==========================================================================
   * `findSeasonByShowTmdbAndNumber` / `findEpisodeByShowTmdbSeasonEpisode` do
   * not exist on `PrismaCatalogCacheRepository` yet — this whole describe
   * block is RED until both are added (see
   * apps/api/src/catalog/infrastructure/prisma-catalog-cache.repository.spec.ts's
   * doc comment for the exact suggested implementation, and remember to also
   * add both signatures to `CatalogAggregateReaderPort`
   * (apps/api/src/catalog/application/ports/catalog-aggregate-reader.port.ts)).
   *
   * This describe block is the REAL-Postgres companion to that unit spec:
   * it seeds a Show/Season/Episode tree via the repository's own
   * `upsertShow`/`upsertSeason`/`upsertEpisode` (the same write path
   * `GetOrSyncShowUseCase` drives), exactly as the `ratings` module will find
   * it after a get-or-sync — then resolves it back down by
   * `(showTmdbId, seasonNumber[, episodeNumber])`, proving the nested
   * `show.tmdbId` / `season.show.tmdbId` FK join actually works against real
   * relations, not just that the right arguments reached a mock.
   * ==========================================================================
   */
  describe('season/episode resolution by (showTmdbId, number[, number]) — ratings prerequisite', () => {
    it('resolves a season by (showTmdbId, seasonNumber) to its internal id', async () => {
      const show = await repository.upsertShow({ tmdbId: 8000, title: 'Ratings Prereq Show' });
      const season = await repository.upsertSeason({ showId: show.id, seasonNumber: 1, title: 'Season One' });

      const result = await repository.findSeasonByShowTmdbAndNumber(8000, 1);

      expect(result).toEqual({ id: season.id });
    });

    it('resolves season 0 (specials) correctly', async () => {
      const show = await repository.upsertShow({ tmdbId: 8001, title: 'Ratings Prereq Show With Specials' });
      const specials = await repository.upsertSeason({ showId: show.id, seasonNumber: 0, title: 'Specials' });

      const result = await repository.findSeasonByShowTmdbAndNumber(8001, 0);

      expect(result).toEqual({ id: specials.id });
    });

    it('returns null when the show tmdbId does not exist at all', async () => {
      await expect(repository.findSeasonByShowTmdbAndNumber(999999801, 1)).resolves.toBeNull();
    });

    it('returns null when the show exists but that season number does not', async () => {
      const show = await repository.upsertShow({ tmdbId: 8002, title: 'Single Season Show' });
      await repository.upsertSeason({ showId: show.id, seasonNumber: 1 });

      await expect(repository.findSeasonByShowTmdbAndNumber(8002, 2)).resolves.toBeNull();
    });

    it('never cross-resolves a season number belonging to a DIFFERENT show sharing the same season number', async () => {
      const showA = await repository.upsertShow({ tmdbId: 8003, title: 'Show A' });
      const showB = await repository.upsertShow({ tmdbId: 8004, title: 'Show B' });
      const seasonA = await repository.upsertSeason({ showId: showA.id, seasonNumber: 1, title: 'A S1' });
      await repository.upsertSeason({ showId: showB.id, seasonNumber: 1, title: 'B S1' });

      const result = await repository.findSeasonByShowTmdbAndNumber(8003, 1);

      expect(result).toEqual({ id: seasonA.id });
    });

    it('resolves an episode by (showTmdbId, seasonNumber, episodeNumber) to its internal id', async () => {
      const show = await repository.upsertShow({ tmdbId: 8005, title: 'Ratings Prereq Show 2' });
      const season = await repository.upsertSeason({ showId: show.id, seasonNumber: 1 });
      const episode = await repository.upsertEpisode({ seasonId: season.id, episodeNumber: 1, title: 'Pilot' });

      const result = await repository.findEpisodeByShowTmdbSeasonEpisode(8005, 1, 1);

      expect(result).toEqual({ id: episode.id });
    });

    it('returns null when the show tmdbId does not exist at all', async () => {
      await expect(repository.findEpisodeByShowTmdbSeasonEpisode(999999802, 1, 1)).resolves.toBeNull();
    });

    it('returns null when the show + season resolve but that episode number does not', async () => {
      const show = await repository.upsertShow({ tmdbId: 8006, title: 'Short Season Show' });
      const season = await repository.upsertSeason({ showId: show.id, seasonNumber: 1 });
      await repository.upsertEpisode({ seasonId: season.id, episodeNumber: 1 });

      await expect(repository.findEpisodeByShowTmdbSeasonEpisode(8006, 1, 2)).resolves.toBeNull();
    });

    it('returns null when the show resolves but the season number itself does not exist', async () => {
      const show = await repository.upsertShow({ tmdbId: 8007, title: 'One Season Show' });
      const season = await repository.upsertSeason({ showId: show.id, seasonNumber: 1 });
      await repository.upsertEpisode({ seasonId: season.id, episodeNumber: 1 });

      await expect(repository.findEpisodeByShowTmdbSeasonEpisode(8007, 2, 1)).resolves.toBeNull();
    });

    it('never cross-resolves an episode number belonging to a DIFFERENT season of the same show', async () => {
      const show = await repository.upsertShow({ tmdbId: 8008, title: 'Multi Season Show' });
      const season1 = await repository.upsertSeason({ showId: show.id, seasonNumber: 1 });
      const season2 = await repository.upsertSeason({ showId: show.id, seasonNumber: 2 });
      await repository.upsertEpisode({ seasonId: season1.id, episodeNumber: 1, title: 'S1E1' });
      const season2Episode1 = await repository.upsertEpisode({
        seasonId: season2.id,
        episodeNumber: 1,
        title: 'S2E1',
      });

      const result = await repository.findEpisodeByShowTmdbSeasonEpisode(8008, 2, 1);

      expect(result).toEqual({ id: season2Episode1.id });
    });
  });

  /**
   * Batch cache-only summary reads backing `POST /catalog/summary` (audit
   * infra-cost #1 — kills the local-first read models' per-item catalog N+1).
   * Real relations: seed Show/Season/Episode trees via the repository's own
   * upserts, then prove a SINGLE `WHERE tmdbId IN (...)` read returns the
   * flattened lean summaries, in season/episode order, for exactly the cached
   * ids requested (uncached ids omitted, empty input short-circuited).
   */
  describe('batch summaries by tmdbId — POST /catalog/summary backing', () => {
    it('returns lean show summaries (flattened, ordered episodes) for cached ids and omits uncached ids', async () => {
      const show = await repository.upsertShow({ tmdbId: 9100, title: 'Batch Show', posterPath: '/p.jpg' });
      const s1 = await repository.upsertSeason({ showId: show.id, seasonNumber: 1 });
      const s2 = await repository.upsertSeason({ showId: show.id, seasonNumber: 2 });
      // Insert out of order to prove the ORDER BY, not insertion order, decides.
      await repository.upsertEpisode({ seasonId: s2.id, episodeNumber: 1, title: 'S2E1', runtimeMinutes: 50 });
      await repository.upsertEpisode({
        seasonId: s1.id,
        episodeNumber: 2,
        title: 'S1E2',
        airDate: new Date('2020-02-02T00:00:00Z'),
        runtimeMinutes: 42,
      });
      await repository.upsertEpisode({ seasonId: s1.id, episodeNumber: 1, title: 'S1E1', runtimeMinutes: null });

      const summaries = await repository.findShowSummariesByTmdbIds([9100, 999999900]);

      expect(summaries).toHaveLength(1);
      const summary = summaries[0];
      expect(summary).toMatchObject({ tmdbId: 9100, title: 'Batch Show', posterPath: '/p.jpg' });
      expect(summary?.episodes).toEqual([
        { seasonNumber: 1, episodeNumber: 1, title: 'S1E1', airDate: null, runtimeMinutes: null },
        { seasonNumber: 1, episodeNumber: 2, title: 'S1E2', airDate: '2020-02-02', runtimeMinutes: 42 },
        { seasonNumber: 2, episodeNumber: 1, title: 'S2E1', airDate: null, runtimeMinutes: 50 },
      ]);
    });

    it('returns lean movie summaries for cached ids only', async () => {
      await repository.upsertMovie({ tmdbId: 9200, title: 'Batch Movie', posterPath: null, runtimeMinutes: 120 });

      const summaries = await repository.findMovieSummariesByTmdbIds([9200, 999999901]);

      expect(summaries).toEqual([{ tmdbId: 9200, title: 'Batch Movie', posterPath: null, runtimeMinutes: 120 }]);
    });

    it('short-circuits an empty id list to [] without touching the DB', async () => {
      await expect(repository.findShowSummariesByTmdbIds([])).resolves.toEqual([]);
      await expect(repository.findMovieSummariesByTmdbIds([])).resolves.toEqual([]);
    });
  });

  /**
   * Per-language synopsis overlay (localized descriptions). Cache-only side
   * table keyed by (mediaType, tmdbId, language); upsert is idempotent.
   */
  describe('per-language overview overlay', () => {
    it('returns null for an uncached (mediaType, tmdbId, language)', async () => {
      await expect(repository.findOverview('SHOW', 12345, 'fr')).resolves.toBeNull();
    });

    it('upserts then reads back the localized overview, scoped by language', async () => {
      const at = new Date('2026-07-14T00:00:00.000Z');
      await repository.upsertOverview('SHOW', 9300, 'fr', 'Synopsis FR', at);
      await repository.upsertOverview('SHOW', 9300, 'en', 'Synopsis EN', at);

      const fr = await repository.findOverview('SHOW', 9300, 'fr');
      expect(fr?.overview).toBe('Synopsis FR');
      const en = await repository.findOverview('SHOW', 9300, 'en');
      expect(en?.overview).toBe('Synopsis EN');
      // Different media type with the same id is a distinct row.
      await expect(repository.findOverview('MOVIE', 9300, 'fr')).resolves.toBeNull();
    });

    it('is idempotent on (mediaType, tmdbId, language) — a second upsert updates in place', async () => {
      const at = new Date('2026-07-14T00:00:00.000Z');
      await repository.upsertOverview('MOVIE', 9301, 'fr', 'Ancien', at);
      await repository.upsertOverview('MOVIE', 9301, 'fr', 'Nouveau', new Date(at.getTime() + 1000));

      const row = await repository.findOverview('MOVIE', 9301, 'fr');
      expect(row?.overview).toBe('Nouveau');
      await expect(prisma.mediaOverview.count({ where: { mediaType: 'MOVIE', tmdbId: 9301, language: 'fr' } })).resolves.toBe(1);
    });
  });
});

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
});

import { describe, expect, it, jest } from '@jest/globals';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import { PrismaCatalogCacheRepository } from './prisma-catalog-cache.repository.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — CATALOG PREREQUISITE FOR `ratings`
 * ============================================================================
 * `PrismaCatalogCacheRepository` does not yet expose
 * `findSeasonByShowTmdbAndNumber` / `findEpisodeByShowTmdbSeasonEpisode`. This
 * whole file is RED until both methods exist on the class (TypeScript fails
 * to compile the calls below otherwise).
 *
 * The new `ratings` module resolves a season/episode target — addressed by
 * the client as `(showTmdbId, seasonNumber[, episodeNumber])`, NOT by an
 * internal Season/Episode id — down to the internal id it needs to write
 * into `Rating.seasonId`/`Rating.episodeId`. `GetOrSyncShowUseCase` already
 * hydrates a show's seasons/episodes into the cache by internal `showId`; it
 * has no notion of `showTmdbId` lookups for a season/episode NUMBER, which is
 * exactly the gap these two new methods fill.
 *
 * Add BOTH of the following to `CatalogAggregateReaderPort`
 * (apps/api/src/catalog/application/ports/catalog-aggregate-reader.port.ts)
 * AND implement them on `PrismaCatalogCacheRepository`
 * (apps/api/src/catalog/infrastructure/prisma-catalog-cache.repository.ts):
 *
 *   findSeasonByShowTmdbAndNumber(showTmdbId: number, seasonNumber: number): Promise<{ id: string } | null>;
 *   findEpisodeByShowTmdbSeasonEpisode(showTmdbId: number, seasonNumber: number, episodeNumber: number): Promise<{ id: string } | null>;
 *
 * Following the EXISTING `findXByY` convention in this same file (see
 * `findShowByTmdbId`/`findShowByTvdbId`/`findMovieByImdbId`): return `null` on
 * ANY kind of miss (show doesn't exist at all, OR show exists but that
 * season/episode number doesn't) — never throw. There is no
 * "MediaNotFoundError"-style exception path for a pure cache-read miss in
 * this file today, and there should not be one for these two new methods
 * either; the `ratings` use-case layer is the one that turns a `null` into a
 * thrown `RatingTargetNotFoundError` (see
 * apps/api/src/ratings/application/use-cases/upsert-rating.use-case.spec.ts).
 *
 * Suggested Prisma query shape (avoids a manual two-round-trip
 * `findShowByTmdbId` + `findSeasonByShowIdAndNumber`, in one nested query
 * instead — mirrors how `upsertSeason`'s `where: { showId_seasonNumber: {...} } }`
 * already keys off a compound unique index one level down):
 *
 *   async findSeasonByShowTmdbAndNumber(showTmdbId: number, seasonNumber: number): Promise<{ id: string } | null> {
 *     const row = await this.prisma.season.findFirst({
 *       where: { seasonNumber, show: { tmdbId: showTmdbId } },
 *       select: { id: true },
 *     });
 *     return row === null ? null : { id: row.id };
 *   }
 *
 *   async findEpisodeByShowTmdbSeasonEpisode(showTmdbId: number, seasonNumber: number, episodeNumber: number): Promise<{ id: string } | null> {
 *     const row = await this.prisma.episode.findFirst({
 *       where: { episodeNumber, season: { seasonNumber, show: { tmdbId: showTmdbId } } },
 *       select: { id: true },
 *     });
 *     return row === null ? null : { id: row.id };
 *   }
 *
 * This spec mocks `PrismaService`'s `season`/`episode` delegates directly
 * (no real DB) — see apps/api/test/catalog-cache.integration-spec.ts for the
 * companion real-Postgres integration test of the SAME two methods (added as
 * part of this same RED-phase task, verifying the nested `where` actually
 * resolves correctly against real FK relations, not just that the right
 * arguments were passed to a mock).
 * ============================================================================
 */

type FindFirstMock = jest.Mock<() => Promise<{ id: string } | null>>;

interface FakePrismaClient {
  season: { findFirst: FindFirstMock };
  episode: { findFirst: FindFirstMock };
}

function createFakePrisma(): FakePrismaClient {
  return {
    season: { findFirst: jest.fn<() => Promise<{ id: string } | null>>() },
    episode: { findFirst: jest.fn<() => Promise<{ id: string } | null>>() },
  };
}

function createRepository(prisma: FakePrismaClient): PrismaCatalogCacheRepository {
  return new PrismaCatalogCacheRepository(prisma as unknown as PrismaService);
}

describe('PrismaCatalogCacheRepository — season/episode resolution by (showTmdbId, number[, number])', () => {
  describe('findSeasonByShowTmdbAndNumber', () => {
    it('returns the internal { id } when the show + season number resolve', async () => {
      const prisma = createFakePrisma();
      prisma.season.findFirst.mockResolvedValue({ id: 'season-internal-id' });
      const repository = createRepository(prisma);

      const result = await repository.findSeasonByShowTmdbAndNumber(1399, 1);

      expect(result).toEqual({ id: 'season-internal-id' });
    });

    it('queries via a nested show.tmdbId filter, not a separate show lookup round-trip', async () => {
      const prisma = createFakePrisma();
      prisma.season.findFirst.mockResolvedValue({ id: 'season-internal-id' });
      const repository = createRepository(prisma);

      await repository.findSeasonByShowTmdbAndNumber(1399, 2);

      expect(prisma.season.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ seasonNumber: 2, show: expect.objectContaining({ tmdbId: 1399 }) }),
        }),
      );
    });

    it('returns null (never throws) when no show has that tmdbId at all', async () => {
      const prisma = createFakePrisma();
      prisma.season.findFirst.mockResolvedValue(null);
      const repository = createRepository(prisma);

      await expect(repository.findSeasonByShowTmdbAndNumber(999999999, 1)).resolves.toBeNull();
    });

    it('returns null (never throws) when the show exists but that season number does not', async () => {
      const prisma = createFakePrisma();
      prisma.season.findFirst.mockResolvedValue(null);
      const repository = createRepository(prisma);

      await expect(repository.findSeasonByShowTmdbAndNumber(1399, 99)).resolves.toBeNull();
    });

    it('accepts season number 0 (specials)', async () => {
      const prisma = createFakePrisma();
      prisma.season.findFirst.mockResolvedValue({ id: 'specials-season-id' });
      const repository = createRepository(prisma);

      const result = await repository.findSeasonByShowTmdbAndNumber(1399, 0);

      expect(result).toEqual({ id: 'specials-season-id' });
    });
  });

  describe('findEpisodeByShowTmdbSeasonEpisode', () => {
    it('returns the internal { id } when show + season number + episode number all resolve', async () => {
      const prisma = createFakePrisma();
      prisma.episode.findFirst.mockResolvedValue({ id: 'episode-internal-id' });
      const repository = createRepository(prisma);

      const result = await repository.findEpisodeByShowTmdbSeasonEpisode(1399, 1, 1);

      expect(result).toEqual({ id: 'episode-internal-id' });
    });

    it('queries via a nested season.show.tmdbId filter, chaining all three keys in one query', async () => {
      const prisma = createFakePrisma();
      prisma.episode.findFirst.mockResolvedValue({ id: 'episode-internal-id' });
      const repository = createRepository(prisma);

      await repository.findEpisodeByShowTmdbSeasonEpisode(1399, 2, 5);

      expect(prisma.episode.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            episodeNumber: 5,
            season: expect.objectContaining({
              seasonNumber: 2,
              show: expect.objectContaining({ tmdbId: 1399 }),
            }),
          }),
        }),
      );
    });

    it('returns null (never throws) when no show has that tmdbId at all', async () => {
      const prisma = createFakePrisma();
      prisma.episode.findFirst.mockResolvedValue(null);
      const repository = createRepository(prisma);

      await expect(repository.findEpisodeByShowTmdbSeasonEpisode(999999999, 1, 1)).resolves.toBeNull();
    });

    it('returns null (never throws) when the show + season resolve but the episode number does not', async () => {
      const prisma = createFakePrisma();
      prisma.episode.findFirst.mockResolvedValue(null);
      const repository = createRepository(prisma);

      await expect(repository.findEpisodeByShowTmdbSeasonEpisode(1399, 1, 999)).resolves.toBeNull();
    });

    it('returns null (never throws) when the show resolves but the season number itself does not exist', async () => {
      const prisma = createFakePrisma();
      prisma.episode.findFirst.mockResolvedValue(null);
      const repository = createRepository(prisma);

      await expect(repository.findEpisodeByShowTmdbSeasonEpisode(1399, 99, 1)).resolves.toBeNull();
    });
  });
});

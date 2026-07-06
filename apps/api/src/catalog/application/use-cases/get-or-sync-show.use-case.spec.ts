import { describe, expect, it, jest } from '@jest/globals';

import { MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import { GetOrSyncShowUseCase } from './get-or-sync-show.use-case.js';

/**
 * Pure use-case unit test with mocked ports — no network, no Prisma
 * (InitialPrompt.md §5/§8: cache serveur des métadonnées, jamais de
 * suppression silencieuse d'une relation utilisateur). This file documents
 * the expected contract for the production code:
 *
 *   // ShowFiche / SeasonFiche / EpisodeFiche are @bingelog/shared's
 *   // Zod-inferred fiche types — the same shapes TmdbHttpClient's mapping
 *   // layer already produces (tmdb-http-client.ts), so the ports below carry
 *   // them directly instead of an opaque `unknown` bag.
 *
 *   interface ShowCacheRecord { id: string; tmdbId: number; metadataSyncedAt: Date | null }
 *
 *   interface GetOrSyncShowCacheRepositoryPort {
 *     findByTmdbId(tmdbId: number): Promise<ShowCacheRecord | null>;
 *     upsertShow(input: { tmdbId: number; data: ShowFiche }): Promise<ShowCacheRecord>;
 *     upsertSeason(input: { showId: string; seasonNumber: number; data: SeasonFiche }): Promise<{ id: string }>;
 *     upsertEpisode(input: { seasonId: string; episodeNumber: number; data: EpisodeFiche }): Promise<{ id: string }>;
 *     // Exposed on the port for completeness (e.g. a future admin cleanup
 *     // job might need it) — GetOrSyncShowUseCase itself must NEVER call
 *     // these: a season/episode removed upstream on TMDB must not cascade
 *     // into deleting local user relations (watch history, ratings...).
 *     deleteSeason(seasonId: string): Promise<void>;
 *     deleteEpisode(episodeId: string): Promise<void>;
 *   }
 *
 *   interface GetOrSyncShowTmdbProviderPort {
 *     // Resolves with the full show+seasons+episodes payload, or *throws*
 *     // MediaNotFoundError | TmdbUnavailableError.
 *     fetchShowDetails(tmdbId: number): Promise<{
 *       show: ShowFiche;
 *       seasons: Array<{ season: SeasonFiche; episodes: EpisodeFiche[] }>;
 *     }>;
 *   }
 *
 *   interface ClockPort { now(): Date }
 *
 *   type GetOrSyncShowResult =
 *     | { status: 'synced'; showId: string }
 *     | { status: 'not_found' }
 *     | { status: 'provider_error'; retryable: boolean };
 *
 *   class GetOrSyncShowUseCase {
 *     constructor(deps: {
 *       cacheRepository: GetOrSyncShowCacheRepositoryPort;
 *       tmdbProvider: GetOrSyncShowTmdbProviderPort;
 *       clock: ClockPort;
 *       freshnessTtlMs: number;
 *     });
 *     execute(tmdbId: number): Promise<GetOrSyncShowResult>;
 *   }
 */

const NOW = new Date('2026-07-06T12:00:00.000Z');
const FRESHNESS_TTL_MS = 24 * 60 * 60 * 1000; // 24h

interface ShowCacheRecord {
  id: string;
  tmdbId: number;
  metadataSyncedAt: Date | null;
}

interface ShowFicheFixture {
  tmdbId: number;
  tvdbId: number | null;
  imdbId: string | null;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  firstAirDate: string | null;
}

interface SeasonFicheFixture {
  tmdbId: number | null;
  seasonNumber: number;
  title: string | null;
  overview: string | null;
  posterPath: string | null;
  airDate: string | null;
}

interface EpisodeFicheFixture {
  tmdbId: number | null;
  episodeNumber: number;
  title: string | null;
  overview: string | null;
  airDate: string | null;
  runtimeMinutes: number | null;
}

interface ProviderPayload {
  show: ShowFicheFixture;
  seasons: Array<{ season: SeasonFicheFixture; episodes: EpisodeFicheFixture[] }>;
}

function buildProviderPayload(): ProviderPayload {
  return {
    show: {
      tmdbId: 1399,
      tvdbId: null,
      imdbId: null,
      title: 'Game of Thrones',
      originalTitle: null,
      overview: null,
      posterPath: null,
      firstAirDate: null,
    },
    seasons: [
      {
        season: {
          tmdbId: null,
          seasonNumber: 1,
          title: 'Season 1',
          overview: null,
          posterPath: null,
          airDate: null,
        },
        episodes: [
          { tmdbId: null, episodeNumber: 1, title: 'Winter Is Coming', overview: null, airDate: null, runtimeMinutes: null },
          { tmdbId: null, episodeNumber: 2, title: 'The Kingsroad', overview: null, airDate: null, runtimeMinutes: null },
        ],
      },
    ],
  };
}

function createDeps(cached: ShowCacheRecord | null) {
  const cacheRepository = {
    findByTmdbId: jest.fn(
      (_tmdbId: number): Promise<ShowCacheRecord | null> => Promise.resolve(cached),
    ),
    upsertShow: jest.fn(
      (input: { tmdbId: number; data: unknown }): Promise<ShowCacheRecord> =>
        Promise.resolve({ id: 'show-1', tmdbId: input.tmdbId, metadataSyncedAt: NOW }),
    ),
    upsertSeason: jest.fn(
      (_input: { showId: string; seasonNumber: number; data: unknown }): Promise<{ id: string }> =>
        Promise.resolve({ id: 'season-1' }),
    ),
    upsertEpisode: jest.fn(
      (_input: {
        seasonId: string;
        episodeNumber: number;
        data: unknown;
      }): Promise<{ id: string }> => Promise.resolve({ id: 'episode-1' }),
    ),
    deleteSeason: jest.fn((_seasonId: string): Promise<void> => Promise.resolve(undefined)),
    deleteEpisode: jest.fn((_episodeId: string): Promise<void> => Promise.resolve(undefined)),
  };
  const tmdbProvider = {
    fetchShowDetails: jest.fn(
      (_tmdbId: number): Promise<ProviderPayload> => Promise.resolve(buildProviderPayload()),
    ),
  };
  const clock = { now: jest.fn((): Date => NOW) };

  return { cacheRepository, tmdbProvider, clock };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetOrSyncShowUseCase {
  return new GetOrSyncShowUseCase({ ...deps, freshnessTtlMs: FRESHNESS_TTL_MS });
}

describe('GetOrSyncShowUseCase', () => {
  describe('cache miss', () => {
    it('should fetch from the provider and upsert the show, each season, and each episode', async () => {
      const deps = createDeps(null);
      const useCase = createUseCase(deps);

      const result = await useCase.execute(1399);

      expect(deps.tmdbProvider.fetchShowDetails).toHaveBeenCalledWith(1399);
      expect(deps.cacheRepository.upsertShow).toHaveBeenCalledWith(
        expect.objectContaining({ tmdbId: 1399 }),
      );
      expect(deps.cacheRepository.upsertSeason).toHaveBeenCalledWith(
        expect.objectContaining({ showId: 'show-1', seasonNumber: 1 }),
      );
      expect(deps.cacheRepository.upsertEpisode).toHaveBeenCalledTimes(2);
      expect(result).toEqual({ status: 'synced', showId: 'show-1' });
    });

    it('should never call deleteSeason/deleteEpisode, even though the port exposes them', async () => {
      const deps = createDeps(null);
      const useCase = createUseCase(deps);

      await useCase.execute(1399);

      expect(deps.cacheRepository.deleteSeason).not.toHaveBeenCalled();
      expect(deps.cacheRepository.deleteEpisode).not.toHaveBeenCalled();
    });
  });

  describe('cache hit — fresh (within freshnessTtlMs)', () => {
    it('should serve the cache and never call the provider', async () => {
      const deps = createDeps({
        id: 'show-cached',
        tmdbId: 1399,
        metadataSyncedAt: new Date(NOW.getTime() - 1000),
      });
      const useCase = createUseCase(deps);

      const result = await useCase.execute(1399);

      expect(deps.tmdbProvider.fetchShowDetails).not.toHaveBeenCalled();
      expect(result).toEqual({ status: 'synced', showId: 'show-cached' });
    });

    it('should not upsert anything when serving from a fresh cache', async () => {
      const deps = createDeps({
        id: 'show-cached',
        tmdbId: 1399,
        metadataSyncedAt: new Date(NOW.getTime() - 1000),
      });
      const useCase = createUseCase(deps);

      await useCase.execute(1399);

      expect(deps.cacheRepository.upsertShow).not.toHaveBeenCalled();
      expect(deps.cacheRepository.upsertSeason).not.toHaveBeenCalled();
      expect(deps.cacheRepository.upsertEpisode).not.toHaveBeenCalled();
    });

    it('should treat a metadataSyncedAt exactly at the TTL boundary as still fresh (boundary is inclusive of freshness)', async () => {
      const deps = createDeps({
        id: 'show-cached',
        tmdbId: 1399,
        metadataSyncedAt: new Date(NOW.getTime() - FRESHNESS_TTL_MS),
      });
      const useCase = createUseCase(deps);

      await useCase.execute(1399);

      expect(deps.tmdbProvider.fetchShowDetails).not.toHaveBeenCalled();
    });
  });

  describe('cache hit — expired (past freshnessTtlMs, or never synced)', () => {
    it('should refresh from the provider when metadataSyncedAt is older than freshnessTtlMs', async () => {
      const deps = createDeps({
        id: 'show-cached',
        tmdbId: 1399,
        metadataSyncedAt: new Date(NOW.getTime() - FRESHNESS_TTL_MS - 1),
      });
      const useCase = createUseCase(deps);

      const result = await useCase.execute(1399);

      expect(deps.tmdbProvider.fetchShowDetails).toHaveBeenCalledWith(1399);
      expect(result).toEqual({ status: 'synced', showId: 'show-1' });
    });

    it('should refresh from the provider when metadataSyncedAt is null (row exists but was never synced)', async () => {
      const deps = createDeps({ id: 'show-cached', tmdbId: 1399, metadataSyncedAt: null });
      const useCase = createUseCase(deps);

      await useCase.execute(1399);

      expect(deps.tmdbProvider.fetchShowDetails).toHaveBeenCalledWith(1399);
    });

    it('should upsert the SAME show (idempotent by tmdbId) rather than creating a second one on refresh', async () => {
      const deps = createDeps({
        id: 'show-cached',
        tmdbId: 1399,
        metadataSyncedAt: new Date(NOW.getTime() - FRESHNESS_TTL_MS - 1),
      });
      deps.cacheRepository.upsertShow.mockResolvedValue({
        id: 'show-cached',
        tmdbId: 1399,
        metadataSyncedAt: NOW,
      });
      const useCase = createUseCase(deps);

      const result = await useCase.execute(1399);

      expect(deps.cacheRepository.upsertShow).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ status: 'synced', showId: 'show-cached' });
    });
  });

  describe('idempotence across repeated calls', () => {
    it('should only hit the provider once when called twice back-to-back once the cache has been warmed', async () => {
      const deps = createDeps(null);
      const useCase = createUseCase(deps);

      await useCase.execute(1399);

      // Simulate the second call observing the now-synced cache row.
      deps.cacheRepository.findByTmdbId.mockResolvedValue({
        id: 'show-1',
        tmdbId: 1399,
        metadataSyncedAt: NOW,
      });

      const secondResult = await useCase.execute(1399);

      expect(deps.tmdbProvider.fetchShowDetails).toHaveBeenCalledTimes(1);
      expect(secondResult).toEqual({ status: 'synced', showId: 'show-1' });
    });
  });

  describe('provider failures', () => {
    it('should return not_found and upsert nothing when the provider reports no such show', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.fetchShowDetails.mockRejectedValue(new MediaNotFoundError());
      const useCase = createUseCase(deps);

      const result = await useCase.execute(99999999);

      expect(result).toEqual({ status: 'not_found' });
      expect(deps.cacheRepository.upsertShow).not.toHaveBeenCalled();
    });

    it('should return provider_error(retryable=true) for a transient failure without upserting', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.fetchShowDetails.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      const result = await useCase.execute(1399);

      expect(result).toEqual({ status: 'provider_error', retryable: true });
      expect(deps.cacheRepository.upsertShow).not.toHaveBeenCalled();
    });

    it('should return provider_error(retryable=false) for a non-retryable failure', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.fetchShowDetails.mockRejectedValue(new TmdbUnavailableError(false));
      const useCase = createUseCase(deps);

      const result = await useCase.execute(1399);

      expect(result).toEqual({ status: 'provider_error', retryable: false });
    });

    it('should refresh (call the provider) rather than serve a stale row when the cache is expired, even if that call then fails', async () => {
      const deps = createDeps({
        id: 'show-cached',
        tmdbId: 1399,
        metadataSyncedAt: new Date(NOW.getTime() - FRESHNESS_TTL_MS - 1),
      });
      deps.tmdbProvider.fetchShowDetails.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      const result = await useCase.execute(1399);

      expect(deps.tmdbProvider.fetchShowDetails).toHaveBeenCalledWith(1399);
      expect(result).toEqual({ status: 'provider_error', retryable: true });
    });
  });
});

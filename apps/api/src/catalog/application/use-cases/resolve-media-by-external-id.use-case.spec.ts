import { describe, expect, it, jest } from '@jest/globals';

import { AmbiguousMatchError, MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import { ResolveMediaByExternalIdUseCase } from './resolve-media-by-external-id.use-case.js';

/**
 * Pure use-case unit test with mocked ports — no network, no Prisma
 * (InitialPrompt.md §5 "Résolution des métadonnées": "faire correspondre
 * chaque entrée (IDs TVDB/IMDB...) aux identifiants TMDB internes"). This
 * file documents the expected contract for the (not-yet-written) production
 * code:
 *
 *   type CatalogMediaType = 'SHOW' | 'MOVIE';
 *
 *   interface ExternalIdQuery { tvdbId?: number; imdbId?: string }
 *
 *   interface CachedMediaRecord { entityId: string; tmdbId: number; mediaType: CatalogMediaType }
 *
 *   interface ResolveByExternalIdCacheRepositoryPort {
 *     findByExternalId(query: ExternalIdQuery): Promise<CachedMediaRecord | null>;
 *     upsertByTmdbId(input: {
 *       tmdbId: number;
 *       mediaType: CatalogMediaType;
 *       data: unknown; // ShowFiche | MovieFiche, from @bingelog/shared
 *     }): Promise<CachedMediaRecord>;
 *   }
 *
 *   interface ResolveByExternalIdTmdbProviderPort {
 *     // Resolves with the matched entity's data, or *throws*:
 *     //   MediaNotFoundError    — nothing matches this external id
 *     //   AmbiguousMatchError   — several plausible candidates, no clear winner
 *     //   TmdbUnavailableError  — transient/permanent provider failure (retryable flag)
 *     findByExternalId(query: ExternalIdQuery): Promise<{
 *       mediaType: CatalogMediaType;
 *       data: unknown;
 *     }>;
 *   }
 *
 *   class ResolveMediaByExternalIdUseCase {
 *     constructor(deps: {
 *       cacheRepository: ResolveByExternalIdCacheRepositoryPort;
 *       tmdbProvider: ResolveByExternalIdTmdbProviderPort;
 *     });
 *     execute(query: ExternalIdQuery): Promise<MatchResult>; // MatchResult from @bingelog/shared
 *   }
 */

interface CachedMediaRecord {
  entityId: string;
  tmdbId: number;
  mediaType: 'SHOW' | 'MOVIE';
}

function createDeps(cached: CachedMediaRecord | null) {
  const cacheRepository = {
    findByExternalId: jest.fn(
      (_query: { tvdbId?: number; imdbId?: string }): Promise<CachedMediaRecord | null> =>
        Promise.resolve(cached),
    ),
    upsertByTmdbId: jest.fn(
      (input: {
        tmdbId: number;
        mediaType: 'SHOW' | 'MOVIE';
        data: unknown;
      }): Promise<CachedMediaRecord> =>
        Promise.resolve({ entityId: 'entity-1', tmdbId: input.tmdbId, mediaType: input.mediaType }),
    ),
  };
  const tmdbProvider = {
    findByExternalId: jest.fn(
      (_query: {
        tvdbId?: number;
        imdbId?: string;
      }): Promise<{ mediaType: 'SHOW' | 'MOVIE'; data: unknown }> =>
        Promise.resolve({ mediaType: 'SHOW', data: { tmdbId: 999, title: 'Provider Show' } }),
    ),
  };

  return { cacheRepository, tmdbProvider };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ResolveMediaByExternalIdUseCase {
  return new ResolveMediaByExternalIdUseCase(deps);
}

describe('ResolveMediaByExternalIdUseCase', () => {
  describe('cache hit', () => {
    it('should return a matched result straight from the cache without querying the provider', async () => {
      const deps = createDeps({ entityId: 'entity-cached', tmdbId: 1399, mediaType: 'SHOW' });
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(result).toEqual({ status: 'matched', tmdbId: 1399, entityId: 'entity-cached' });
      expect(deps.tmdbProvider.findByExternalId).not.toHaveBeenCalled();
    });

    it('should never call upsertByTmdbId on a cache hit (nothing changed, nothing to write)', async () => {
      const deps = createDeps({ entityId: 'entity-cached', tmdbId: 1399, mediaType: 'SHOW' });
      const useCase = createUseCase(deps);

      await useCase.execute({ imdbId: 'tt0944947' });

      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('cache miss — provider finds a match', () => {
    it('should query the provider and upsert the result into the cache, returning matched with the new entityId', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockResolvedValue({
        mediaType: 'SHOW',
        data: { tmdbId: 1399, title: 'Game of Thrones' },
      });
      deps.cacheRepository.upsertByTmdbId.mockResolvedValue({
        entityId: 'entity-new',
        tmdbId: 1399,
        mediaType: 'SHOW',
      });
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(deps.tmdbProvider.findByExternalId).toHaveBeenCalledWith({ tvdbId: 121361 });
      expect(deps.cacheRepository.upsertByTmdbId).toHaveBeenCalledWith(
        expect.objectContaining({ tmdbId: 1399, mediaType: 'SHOW' }),
      );
      expect(result).toEqual({ status: 'matched', tmdbId: 1399, entityId: 'entity-new' });
    });
  });

  describe('cache miss — provider finds nothing', () => {
    it('should return not_found and must never call upsertByTmdbId', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new MediaNotFoundError());
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 99999999 });

      expect(result).toEqual({ status: 'not_found' });
      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('cache miss — provider finds several plausible candidates', () => {
    it('should return ambiguous with the candidate list, and must never call upsertByTmdbId', async () => {
      const deps = createDeps(null);
      const candidates = [
        {
          tmdbId: 1,
          title: 'A Star Is Born',
          originalTitle: null,
          year: 1976,
          posterPath: null,
          mediaType: 'MOVIE' as const,
          score: 0.7,
        },
        {
          tmdbId: 2,
          title: 'A Star Is Born',
          originalTitle: null,
          year: 2018,
          posterPath: null,
          mediaType: 'MOVIE' as const,
          score: 0.7,
        },
      ];
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new AmbiguousMatchError(candidates));
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ imdbId: 'tt0075860' });

      expect(result).toEqual({ status: 'ambiguous', candidates });
      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('cache miss — transient provider error', () => {
    it('should return provider_error(retryable=true) for a transient failure, never treating it as not_found', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(result).toEqual({ status: 'provider_error', retryable: true });
    });

    it('should return provider_error(retryable=false) for a non-retryable failure', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new TmdbUnavailableError(false));
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ tvdbId: 121361 });

      expect(result).toEqual({ status: 'provider_error', retryable: false });
    });

    it('should never call upsertByTmdbId when the provider errors out', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.findByExternalId.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      await useCase.execute({ tvdbId: 121361 });

      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('input handling', () => {
    it('should query the cache repository with exactly the external id(s) provided', async () => {
      const deps = createDeps({ entityId: 'entity-cached', tmdbId: 1, mediaType: 'MOVIE' });
      const useCase = createUseCase(deps);

      await useCase.execute({ tvdbId: 1, imdbId: 'tt0000001' });

      expect(deps.cacheRepository.findByExternalId).toHaveBeenCalledWith({
        tvdbId: 1,
        imdbId: 'tt0000001',
      });
    });
  });
});

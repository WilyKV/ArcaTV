import { describe, expect, it, jest } from '@jest/globals';

import { TmdbUnavailableError } from '../../domain/errors.js';
import { ResolveMediaByTitleUseCase } from './resolve-media-by-title.use-case.js';

/**
 * Pure use-case unit test. Only the I/O port (TMDB search) and the cache
 * repository are mocked; the matching decision itself is delegated to the
 * REAL `TitleMatchingPolicy`, constructed internally by
 * `ResolveMediaByTitleUseCase` from an injected config (same pattern as
 * `LoginUseCase` constructing a real `LockoutPolicy` from an injected config,
 * see apps/api/src/account/application/use-cases/login.use-case.ts and its
 * spec, which likewise never imports `LockoutPolicy` directly) — the policy
 * is pure/deterministic, so there is nothing to gain from mocking it, and
 * doing so would let this test drift from the actual matching behaviour.
 * This is why `TitleMatchingPolicy` itself is never imported here: the tests
 * below exercise it indirectly (e.g. casing/accents/article normalization,
 * ambiguous, not_found) purely through `useCase.execute(...)`.
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   type CatalogMediaType = 'SHOW' | 'MOVIE';
 *
 *   interface TitleQuery { title: string; year: number | null; mediaType: CatalogMediaType }
 *
 *   interface TitleSearchHit {
 *     tmdbId: number;
 *     title: string;
 *     originalTitle: string | null;
 *     year: number | null;
 *     posterPath: string | null;
 *     mediaType: CatalogMediaType;
 *   }
 *
 *   interface ResolveByTitleTmdbSearchPort {
 *     // Resolves with zero or more hits, or *throws* TmdbUnavailableError.
 *     searchByTitle(query: TitleQuery): Promise<TitleSearchHit[]>;
 *   }
 *
 *   interface ResolveByTitleCacheRepositoryPort {
 *     upsertByTmdbId(input: {
 *       tmdbId: number;
 *       mediaType: CatalogMediaType;
 *       data: unknown;
 *     }): Promise<{ entityId: string; tmdbId: number; mediaType: CatalogMediaType }>;
 *   }
 *
 *   class ResolveMediaByTitleUseCase {
 *     constructor(deps: {
 *       tmdbSearch: ResolveByTitleTmdbSearchPort;
 *       cacheRepository: ResolveByTitleCacheRepositoryPort;
 *       matching?: TitleMatchingPolicyConfig; // same config type TitleMatchingPolicy's constructor takes
 *     });
 *     execute(query: TitleQuery): Promise<MatchResult>; // MatchResult from @bingelog/shared
 *   }
 *
 * NOTE FOR THE GREEN-PHASE DEVELOPER — MatchedResult gains `mediaType`:
 * the `matched` assertions below now require a `mediaType` field, mirroring
 * the same prerequisite documented at length in
 * `resolve-media-by-external-id.use-case.spec.ts`. Here the value is already
 * known via `decision.candidate.mediaType` (equivalently `upserted.mediaType`,
 * returned by `ResolveByTitleCacheRepositoryPort.upsertByTmdbId`) — `execute()`'s
 * `matched` return must become:
 *   `return { status: 'matched', tmdbId: upserted.tmdbId, entityId: upserted.entityId, mediaType: upserted.mediaType };`
 */

interface TitleSearchHit {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  posterPath: string | null;
  mediaType: 'SHOW' | 'MOVIE';
}

function createDeps(hits: TitleSearchHit[]) {
  const tmdbSearch = {
    searchByTitle: jest.fn(
      (_query: { title: string; year: number | null; mediaType: 'SHOW' | 'MOVIE' }): Promise<
        TitleSearchHit[]
      > => Promise.resolve(hits),
    ),
  };
  const cacheRepository = {
    upsertByTmdbId: jest.fn(
      (input: {
        tmdbId: number;
        mediaType: 'SHOW' | 'MOVIE';
        data: unknown;
      }): Promise<{ entityId: string; tmdbId: number; mediaType: 'SHOW' | 'MOVIE' }> =>
        Promise.resolve({ entityId: 'entity-1', tmdbId: input.tmdbId, mediaType: input.mediaType }),
    ),
  };

  return { tmdbSearch, cacheRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ResolveMediaByTitleUseCase {
  return new ResolveMediaByTitleUseCase(deps);
}

describe('ResolveMediaByTitleUseCase', () => {
  describe('automatic match', () => {
    it('should upsert the winning candidate into the cache and return matched with its entityId', async () => {
      const deps = createDeps([
        {
          tmdbId: 438631,
          title: 'Dune',
          originalTitle: 'Dune',
          year: 2021,
          posterPath: '/poster.jpg',
          mediaType: 'MOVIE',
        },
      ]);
      deps.cacheRepository.upsertByTmdbId.mockResolvedValue({
        entityId: 'entity-dune',
        tmdbId: 438631,
        mediaType: 'MOVIE',
      });
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ title: 'Dune', year: 2021, mediaType: 'MOVIE' });

      expect(deps.cacheRepository.upsertByTmdbId).toHaveBeenCalledWith(
        expect.objectContaining({ tmdbId: 438631, mediaType: 'MOVIE' }),
      );
      expect(result).toEqual({
        status: 'matched',
        tmdbId: 438631,
        entityId: 'entity-dune',
        mediaType: 'MOVIE',
      });
    });

    it('should still auto-match when the query title differs only by casing/accents/leading article', async () => {
      const deps = createDeps([
        {
          tmdbId: 9,
          title: 'La Casa de Papel',
          originalTitle: 'La Casa de Papel',
          year: 2017,
          posterPath: null,
          mediaType: 'SHOW',
        },
      ]);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        title: 'casa de papel',
        year: 2017,
        mediaType: 'SHOW',
      });

      expect(result).toEqual({
        status: 'matched',
        tmdbId: 9,
        entityId: 'entity-1',
        mediaType: 'SHOW',
      });
    });
  });

  describe('ambiguous', () => {
    it('should return ambiguous with every plausible candidate (full MatchCandidate shape, score included) and never upsert', async () => {
      const deps = createDeps([
        {
          tmdbId: 1,
          title: 'A Star Is Born',
          originalTitle: null,
          year: 1976,
          posterPath: null,
          mediaType: 'MOVIE',
        },
        {
          tmdbId: 2,
          title: 'A Star Is Born',
          originalTitle: null,
          year: 2018,
          posterPath: null,
          mediaType: 'MOVIE',
        },
      ]);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        title: 'A Star Is Born',
        year: null,
        mediaType: 'MOVIE',
      });

      expect(result.status).toBe('ambiguous');
      if (result.status === 'ambiguous') {
        expect(result.candidates).toHaveLength(2);
        expect(result.candidates.map((c) => c.tmdbId).sort()).toEqual([1, 2]);
        for (const c of result.candidates) {
          expect(typeof c.score).toBe('number');
          expect(c.score).toBeGreaterThanOrEqual(0);
          expect(c.score).toBeLessThanOrEqual(1);
        }
      }
      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });
  });

  describe('not_found', () => {
    it('should return not_found and never upsert when the provider returns no hits at all', async () => {
      const deps = createDeps([]);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        title: 'Completely Unknown Title Xyz',
        year: 2020,
        mediaType: 'SHOW',
      });

      expect(result).toEqual({ status: 'not_found' });
      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });

    it('should return not_found when every hit is unrelated to the query title', async () => {
      const deps = createDeps([
        {
          tmdbId: 1,
          title: 'Completely Different Show',
          originalTitle: null,
          year: 2020,
          posterPath: null,
          mediaType: 'SHOW',
        },
      ]);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        title: 'Nonexistent Title Xyz',
        year: 2020,
        mediaType: 'SHOW',
      });

      expect(result).toEqual({ status: 'not_found' });
    });
  });

  describe('provider_error', () => {
    it('should return provider_error(retryable) and never invoke the matching policy or the cache when the search itself fails', async () => {
      const deps = createDeps([]);
      deps.tmdbSearch.searchByTitle.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ title: 'Dune', year: 2021, mediaType: 'MOVIE' });

      expect(result).toEqual({ status: 'provider_error', retryable: true });
      expect(deps.cacheRepository.upsertByTmdbId).not.toHaveBeenCalled();
    });

    it('should propagate retryable=false for a non-retryable provider failure', async () => {
      const deps = createDeps([]);
      deps.tmdbSearch.searchByTitle.mockRejectedValue(new TmdbUnavailableError(false));
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ title: 'Dune', year: 2021, mediaType: 'MOVIE' });

      expect(result).toEqual({ status: 'provider_error', retryable: false });
    });
  });

  describe('search call contract', () => {
    it('should call the TMDB search port with exactly the query it was given', async () => {
      const deps = createDeps([]);
      const useCase = createUseCase(deps);

      await useCase.execute({ title: 'Dune', year: 2021, mediaType: 'MOVIE' });

      expect(deps.tmdbSearch.searchByTitle).toHaveBeenCalledWith({
        title: 'Dune',
        year: 2021,
        mediaType: 'MOVIE',
      });
    });
  });
});

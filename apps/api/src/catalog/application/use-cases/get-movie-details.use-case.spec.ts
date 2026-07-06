import { describe, expect, it, jest } from '@jest/globals';

import { MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import { GetMovieDetailsUseCase } from './get-movie-details.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * `get-movie-details.use-case.ts` does not exist yet — this whole file is RED
 * until it is created (Jest/ts-jest will fail to resolve the import above).
 *
 * Built "sur le modèle de get-or-sync-show.use-case.ts" (per the task brief):
 * same freshness-window cache-or-refresh shape, same idempotent upsert, same
 * error-as-value convention for INTERNAL callers — see get-or-sync-show
 * .use-case.spec.ts, which this file mirrors line-for-line. Backs
 * `GET /api/v1/catalog/movies/:tmdbId` (InitialPrompt.md §4/§9); the
 * (not-yet-written) CatalogController translates this use-case's
 * result-as-value into either a 200 response or a *thrown*
 * MediaNotFoundError/TmdbUnavailableError for CatalogErrorFilter to map to
 * problem+json — see apps/api/test/catalog-http.e2e-spec.ts's header note.
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   // MovieFiche is @bingelog/shared's Zod-inferred fiche type — the same
 *   // shape TmdbHttpClient.getMovieDetails already maps its response into.
 *
 *   interface MovieCacheRecord { id: string; tmdbId: number; metadataSyncedAt: Date | null }
 *
 *   interface GetMovieDetailsCacheRepositoryPort {
 *     findByTmdbId(tmdbId: number): Promise<MovieCacheRecord | null>;
 *     upsertMovie(input: { tmdbId: number; data: MovieFiche }): Promise<MovieCacheRecord>;
 *   }
 *
 *   interface GetMovieDetailsTmdbProviderPort {
 *     // Resolves with the mapped MovieFiche, or *throws*
 *     // MediaNotFoundError | TmdbUnavailableError.
 *     fetchMovieDetails(tmdbId: number): Promise<MovieFiche>;
 *   }
 *
 *   interface ClockPort { now(): Date } // apps/api/src/catalog/application/ports/clock.port.ts, reused as-is
 *
 *   type GetMovieDetailsResult =
 *     | { status: 'synced'; movieId: string }
 *     | { status: 'not_found' }
 *     | { status: 'provider_error'; retryable: boolean };
 *
 *   class GetMovieDetailsUseCase {
 *     constructor(deps: {
 *       cacheRepository: GetMovieDetailsCacheRepositoryPort;
 *       tmdbProvider: GetMovieDetailsTmdbProviderPort;
 *       clock: ClockPort;
 *       freshnessTtlMs: number;
 *     });
 *     execute(tmdbId: number): Promise<GetMovieDetailsResult>;
 *   }
 *
 * INFRASTRUCTURE NOTE: `apps/api/prisma/schema.prisma`'s `Movie` model
 * already has a `metadataSyncedAt` column (mirrors `Show`) — no migration is
 * needed. However `PrismaCatalogCacheRepository`'s current `CachedMovieRecord`
 * / `toMovieRecord` / `upsertMovie` / `findMovieByTmdbId`
 * (prisma-catalog-cache.repository.ts) do NOT read/return that column yet
 * (unlike the `Show` equivalents, which already do) — extend them (and add a
 * `GetMovieDetailsCacheAdapter` + `GetMovieDetailsTmdbProviderAdapter`
 * mirroring get-or-sync-show-cache.adapter.ts /
 * get-or-sync-show-tmdb-provider.adapter.ts) before this use-case can be
 * wired into CatalogModule.
 */

const NOW = new Date('2026-07-06T12:00:00.000Z');
const FRESHNESS_TTL_MS = 24 * 60 * 60 * 1000; // 24h — same window as GetOrSyncShowUseCase

interface MovieCacheRecord {
  id: string;
  tmdbId: number;
  metadataSyncedAt: Date | null;
}

interface MovieFicheFixture {
  tmdbId: number;
  imdbId: string | null;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  releaseDate: string | null;
  runtimeMinutes: number | null;
}

function buildProviderPayload(): MovieFicheFixture {
  return {
    tmdbId: 438631,
    imdbId: 'tt1160419',
    title: 'Dune',
    originalTitle: 'Dune',
    overview: 'Paul Atreides...',
    posterPath: '/poster.jpg',
    releaseDate: '2021-09-15',
    runtimeMinutes: 155,
  };
}

function createDeps(cached: MovieCacheRecord | null) {
  const cacheRepository = {
    findByTmdbId: jest.fn(
      (_tmdbId: number): Promise<MovieCacheRecord | null> => Promise.resolve(cached),
    ),
    upsertMovie: jest.fn(
      (input: { tmdbId: number; data: unknown }): Promise<MovieCacheRecord> =>
        Promise.resolve({ id: 'movie-1', tmdbId: input.tmdbId, metadataSyncedAt: NOW }),
    ),
  };
  const tmdbProvider = {
    fetchMovieDetails: jest.fn(
      (_tmdbId: number): Promise<MovieFicheFixture> => Promise.resolve(buildProviderPayload()),
    ),
  };
  const clock = { now: jest.fn((): Date => NOW) };

  return { cacheRepository, tmdbProvider, clock };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetMovieDetailsUseCase {
  return new GetMovieDetailsUseCase({ ...deps, freshnessTtlMs: FRESHNESS_TTL_MS });
}

describe('GetMovieDetailsUseCase', () => {
  describe('cache miss', () => {
    it('should fetch from the provider and upsert the movie', async () => {
      const deps = createDeps(null);
      const useCase = createUseCase(deps);

      const result = await useCase.execute(438631);

      expect(deps.tmdbProvider.fetchMovieDetails).toHaveBeenCalledWith(438631);
      expect(deps.cacheRepository.upsertMovie).toHaveBeenCalledWith(
        expect.objectContaining({ tmdbId: 438631 }),
      );
      expect(result).toEqual({ status: 'synced', movieId: 'movie-1' });
    });
  });

  describe('cache hit — fresh (within freshnessTtlMs)', () => {
    it('should serve the cache and never call the provider', async () => {
      const deps = createDeps({
        id: 'movie-cached',
        tmdbId: 438631,
        metadataSyncedAt: new Date(NOW.getTime() - 1000),
      });
      const useCase = createUseCase(deps);

      const result = await useCase.execute(438631);

      expect(deps.tmdbProvider.fetchMovieDetails).not.toHaveBeenCalled();
      expect(result).toEqual({ status: 'synced', movieId: 'movie-cached' });
    });

    it('should not upsert anything when serving from a fresh cache', async () => {
      const deps = createDeps({
        id: 'movie-cached',
        tmdbId: 438631,
        metadataSyncedAt: new Date(NOW.getTime() - 1000),
      });
      const useCase = createUseCase(deps);

      await useCase.execute(438631);

      expect(deps.cacheRepository.upsertMovie).not.toHaveBeenCalled();
    });

    it('should treat a metadataSyncedAt exactly at the TTL boundary as still fresh (boundary is inclusive of freshness)', async () => {
      const deps = createDeps({
        id: 'movie-cached',
        tmdbId: 438631,
        metadataSyncedAt: new Date(NOW.getTime() - FRESHNESS_TTL_MS),
      });
      const useCase = createUseCase(deps);

      await useCase.execute(438631);

      expect(deps.tmdbProvider.fetchMovieDetails).not.toHaveBeenCalled();
    });
  });

  describe('cache hit — expired (past freshnessTtlMs, or never synced)', () => {
    it('should refresh from the provider when metadataSyncedAt is older than freshnessTtlMs', async () => {
      const deps = createDeps({
        id: 'movie-cached',
        tmdbId: 438631,
        metadataSyncedAt: new Date(NOW.getTime() - FRESHNESS_TTL_MS - 1),
      });
      const useCase = createUseCase(deps);

      const result = await useCase.execute(438631);

      expect(deps.tmdbProvider.fetchMovieDetails).toHaveBeenCalledWith(438631);
      expect(result).toEqual({ status: 'synced', movieId: 'movie-1' });
    });

    it('should refresh from the provider when metadataSyncedAt is null (row exists but was never synced)', async () => {
      const deps = createDeps({ id: 'movie-cached', tmdbId: 438631, metadataSyncedAt: null });
      const useCase = createUseCase(deps);

      await useCase.execute(438631);

      expect(deps.tmdbProvider.fetchMovieDetails).toHaveBeenCalledWith(438631);
    });

    it('should upsert the SAME movie (idempotent by tmdbId) rather than creating a second one on refresh', async () => {
      const deps = createDeps({
        id: 'movie-cached',
        tmdbId: 438631,
        metadataSyncedAt: new Date(NOW.getTime() - FRESHNESS_TTL_MS - 1),
      });
      deps.cacheRepository.upsertMovie.mockResolvedValue({
        id: 'movie-cached',
        tmdbId: 438631,
        metadataSyncedAt: NOW,
      });
      const useCase = createUseCase(deps);

      const result = await useCase.execute(438631);

      expect(deps.cacheRepository.upsertMovie).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ status: 'synced', movieId: 'movie-cached' });
    });
  });

  describe('idempotence across repeated calls', () => {
    it('should only hit the provider once when called twice back-to-back once the cache has been warmed', async () => {
      const deps = createDeps(null);
      const useCase = createUseCase(deps);

      await useCase.execute(438631);

      deps.cacheRepository.findByTmdbId.mockResolvedValue({
        id: 'movie-1',
        tmdbId: 438631,
        metadataSyncedAt: NOW,
      });

      const secondResult = await useCase.execute(438631);

      expect(deps.tmdbProvider.fetchMovieDetails).toHaveBeenCalledTimes(1);
      expect(secondResult).toEqual({ status: 'synced', movieId: 'movie-1' });
    });
  });

  describe('provider failures', () => {
    it('should return not_found and upsert nothing when the provider reports no such movie', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.fetchMovieDetails.mockRejectedValue(new MediaNotFoundError());
      const useCase = createUseCase(deps);

      const result = await useCase.execute(999999999);

      expect(result).toEqual({ status: 'not_found' });
      expect(deps.cacheRepository.upsertMovie).not.toHaveBeenCalled();
    });

    it('should return provider_error(retryable=true) for a transient failure without upserting', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.fetchMovieDetails.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      const result = await useCase.execute(438631);

      expect(result).toEqual({ status: 'provider_error', retryable: true });
      expect(deps.cacheRepository.upsertMovie).not.toHaveBeenCalled();
    });

    it('should return provider_error(retryable=false) for a non-retryable failure', async () => {
      const deps = createDeps(null);
      deps.tmdbProvider.fetchMovieDetails.mockRejectedValue(new TmdbUnavailableError(false));
      const useCase = createUseCase(deps);

      const result = await useCase.execute(438631);

      expect(result).toEqual({ status: 'provider_error', retryable: false });
    });

    it('should refresh (call the provider) rather than serve a stale row when the cache is expired, even if that call then fails', async () => {
      const deps = createDeps({
        id: 'movie-cached',
        tmdbId: 438631,
        metadataSyncedAt: new Date(NOW.getTime() - FRESHNESS_TTL_MS - 1),
      });
      deps.tmdbProvider.fetchMovieDetails.mockRejectedValue(new TmdbUnavailableError(true));
      const useCase = createUseCase(deps);

      const result = await useCase.execute(438631);

      expect(deps.tmdbProvider.fetchMovieDetails).toHaveBeenCalledWith(438631);
      expect(result).toEqual({ status: 'provider_error', retryable: true });
    });
  });
});

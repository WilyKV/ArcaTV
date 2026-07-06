import { describe, expect, it, jest } from '@jest/globals';

import { FavoriteMediaNotFoundError, FavoriteProviderUnavailableError } from '../../domain/errors.js';
import { AddFavoriteUseCase } from './add-favorite.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure use-case unit test with mocked ports — no network, no Prisma. Backs
 * `POST /api/v1/favorites`. `userId` ALWAYS comes from `@CurrentUser()` (never
 * from the request body — packages/shared's `addFavoriteSchema` has no
 * `userId` field at all).
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   interface FavoriteRecord {
 *     id: string;
 *     userId: string;
 *     showId: string | null;
 *     movieId: string | null;
 *     createdAt: Date;
 *   }
 *
 *   // IDEMPOTENCE (ADR-0010, "catch P2002" pattern — deliberately DIFFERENT
 *   // from tracking's CreateTrackedItemUseCase, which checks-then-creates):
 *   // the repository's own `create()` attempts an INSERT unconditionally,
 *   // catches the UNIQUE-violation (Prisma P2002) itself, and falls back to
 *   // a `findUnique` for the pre-existing row — reporting `created: false`.
 *   // This use-case trusts that `created` flag verbatim; it never
 *   // pre-checks existence itself (that would just be a second, redundant
 *   // round-trip the repository already had to do).
 *   interface AddFavoriteRepositoryPort {
 *     create(input: {
 *       userId: string;
 *       showId?: string;
 *       movieId?: string;
 *     }): Promise<{ record: FavoriteRecord; created: boolean }>;
 *   }
 *
 *   // Reuses the EXISTING catalog use-cases directly via structural ports —
 *   // same pattern as create-tracked-item.use-case.ts's GetOrSyncShowPort/
 *   // GetMovieDetailsPort.
 *   interface GetOrSyncShowPort { execute(tmdbId: number): Promise<GetOrSyncShowResult>; }
 *   interface GetMovieDetailsPort { execute(tmdbId: number): Promise<GetMovieDetailsResult>; }
 *
 *   class AddFavoriteUseCase {
 *     constructor(deps: {
 *       favoriteRepository: AddFavoriteRepositoryPort;
 *       getOrSyncShow: GetOrSyncShowPort;
 *       getMovieDetails: GetMovieDetailsPort;
 *     });
 *     execute(input: { userId: string; tmdbId: number; mediaType: 'show' | 'movie' }): Promise<FavoriteRecord>;
 *     // executeDetailed also reports `created` so the controller can answer
 *     // 201 (new) vs 200 (idempotent re-add) — mirrors
 *     // CreateTrackedItemUseCase.executeDetailed.
 *     executeDetailed(input: {...}): Promise<{ record: FavoriteRecord; created: boolean }>;
 *   }
 *
 * Behavior:
 *   - Delegates to getOrSyncShow/getMovieDetails (whichever matches
 *     mediaType) to resolve the tmdbId into an internal show/movie id — this
 *     use-case never talks to TMDB itself.
 *   - `{ status: 'not_found' }` -> throws FavoriteMediaNotFoundError (404).
 *   - `{ status: 'provider_error', retryable }` -> throws
 *     FavoriteProviderUnavailableError(retryable) (503).
 *   - `{ status: 'synced' }` -> calls favoriteRepository.create; the
 *     repository is solely responsible for the idempotent no-409 guarantee.
 * ============================================================================
 */

interface FavoriteRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  createdAt: Date;
}

const USER_ID = 'user-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildRecord(overrides: Partial<FavoriteRecord> = {}): FavoriteRecord {
  return {
    id: 'favorite-1',
    userId: USER_ID,
    showId: 'show-1',
    movieId: null,
    createdAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const favoriteRepository = {
    create: jest.fn(
      (input: {
        userId: string;
        showId?: string;
        movieId?: string;
      }): Promise<{ record: FavoriteRecord; created: boolean }> =>
        Promise.resolve({
          record: buildRecord({ userId: input.userId, showId: input.showId ?? null, movieId: input.movieId ?? null }),
          created: true,
        }),
    ),
  };
  const getOrSyncShow = {
    execute: jest.fn(
      (
        _tmdbId: number,
      ): Promise<{ status: 'synced'; showId: string } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean }> =>
        Promise.resolve({ status: 'synced', showId: 'show-1' }),
    ),
  };
  const getMovieDetails = {
    execute: jest.fn(
      (
        _tmdbId: number,
      ): Promise<
        { status: 'synced'; movieId: string } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean }
      > => Promise.resolve({ status: 'synced', movieId: 'movie-1' }),
    ),
  };

  return { favoriteRepository, getOrSyncShow, getMovieDetails };
}

function createUseCase(deps: ReturnType<typeof createDeps>): AddFavoriteUseCase {
  return new AddFavoriteUseCase(deps);
}

describe('AddFavoriteUseCase', () => {
  describe('a show, syncing successfully', () => {
    it('should sync via getOrSyncShow, then create scoped to userId', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(1399);
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
      expect(deps.favoriteRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, showId: 'show-1' }),
      );
      expect(result.showId).toBe('show-1');
    });
  });

  describe('a movie, syncing successfully', () => {
    it('should sync via getMovieDetails (not getOrSyncShow) and create scoped to userId', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, tmdbId: 438631, mediaType: 'movie' });

      expect(deps.getMovieDetails.execute).toHaveBeenCalledWith(438631);
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
      expect(deps.favoriteRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, movieId: 'movie-1' }),
      );
      expect(result.movieId).toBe('movie-1');
    });
  });

  describe('executeDetailed — idempotence trust boundary (ADR-0010)', () => {
    it('should report created=true for a brand-new favorite', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.executeDetailed({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      expect(result.created).toBe(true);
    });

    it('should report created=false verbatim from the repository on an idempotent re-add, WITHOUT any pre-existence check of its own', async () => {
      const deps = createDeps();
      deps.favoriteRepository.create.mockResolvedValue({ record: buildRecord(), created: false });
      const useCase = createUseCase(deps);

      const result = await useCase.executeDetailed({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      expect(result.created).toBe(false);
      expect(deps.favoriteRepository.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('catalog reports not_found', () => {
    it('should throw FavoriteMediaNotFoundError for a show and never touch the repository', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, tmdbId: 999999999, mediaType: 'show' }),
      ).rejects.toBeInstanceOf(FavoriteMediaNotFoundError);
      expect(deps.favoriteRepository.create).not.toHaveBeenCalled();
    });

    it('should throw FavoriteMediaNotFoundError for a movie', async () => {
      const deps = createDeps();
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, tmdbId: 999999999, mediaType: 'movie' }),
      ).rejects.toBeInstanceOf(FavoriteMediaNotFoundError);
    });
  });

  describe('catalog reports provider_error', () => {
    it('should throw FavoriteProviderUnavailableError, propagating retryable=true', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = useCase.execute({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      await expect(result).rejects.toBeInstanceOf(FavoriteProviderUnavailableError);
      await expect(result).rejects.toMatchObject({ code: 'TMDB_UNAVAILABLE', retryable: true });
      expect(deps.favoriteRepository.create).not.toHaveBeenCalled();
    });

    it('should throw FavoriteProviderUnavailableError, propagating retryable=false', async () => {
      const deps = createDeps();
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = useCase.execute({ userId: USER_ID, tmdbId: 438631, mediaType: 'movie' });

      await expect(result).rejects.toBeInstanceOf(FavoriteProviderUnavailableError);
      await expect(result).rejects.toMatchObject({ code: 'TMDB_UNAVAILABLE', retryable: false });
    });
  });
});

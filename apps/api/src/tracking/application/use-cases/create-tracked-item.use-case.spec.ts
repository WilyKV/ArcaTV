import { describe, expect, it, jest } from '@jest/globals';

import { TrackingMediaNotFoundError, TrackingProviderUnavailableError } from '../../domain/errors.js';
import { CreateTrackedItemUseCase } from './create-tracked-item.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure use-case unit test with mocked ports — no network, no Prisma. Backs
 * `POST /api/v1/tracking/items`. `userId` ALWAYS comes from `@CurrentUser()`
 * (never from the request body — see packages/shared's
 * `addTrackedItemSchema`, which has no `userId` field at all), so this
 * use-case's `execute()` input carries `userId` as a plain constructor
 * argument, not something parsed off the wire.
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   interface TrackedItemRecord {
 *     id: string;
 *     userId: string;
 *     showId: string | null;
 *     movieId: string | null;
 *     status: TrackStatus;
 *     createdAt: Date;
 *     updatedAt: Date;
 *   }
 *
 *   interface CreateTrackedItemRepositoryPort {
 *     findByUserAndShow(userId: string, showId: string): Promise<TrackedItemRecord | null>;
 *     findByUserAndMovie(userId: string, movieId: string): Promise<TrackedItemRecord | null>;
 *     create(input: {
 *       userId: string;
 *       showId?: string;
 *       movieId?: string;
 *       status: TrackStatus;
 *     }): Promise<TrackedItemRecord>;
 *   }
 *
 *   // Reuses the EXISTING catalog use-cases directly, typed via
 *   // `Pick<..., 'execute'>` (same structural-port pattern already used by
 *   // get-show-aggregate.use-case.ts's `GetOrSyncShowPort`) so a plain
 *   // `{ execute: jest.fn() }` double satisfies each without importing the
 *   // concrete catalog class.
 *   type GetOrSyncShowPort = Pick<GetOrSyncShowUseCase, 'execute'>; // apps/api/src/catalog
 *   type GetMovieDetailsPort = Pick<GetMovieDetailsUseCase, 'execute'>; // apps/api/src/catalog
 *
 *   class CreateTrackedItemUseCase {
 *     constructor(deps: {
 *       trackedItemRepository: CreateTrackedItemRepositoryPort;
 *       getOrSyncShow: GetOrSyncShowPort;
 *       getMovieDetails: GetMovieDetailsPort;
 *     });
 *     execute(input: {
 *       userId: string;
 *       tmdbId: number;
 *       mediaType: 'show' | 'movie';
 *       status?: TrackStatus;
 *     }): Promise<TrackedItemRecord>;
 *   }
 *
 * Behavior:
 *   - Delegates to `getOrSyncShow`/`getMovieDetails` (whichever matches
 *     `mediaType`) to resolve/refresh the tmdbId into an internal show/movie
 *     id — this use-case never talks to TMDB itself.
 *   - `{ status: 'not_found' }` from the catalog use-case -> throws
 *     `TrackingMediaNotFoundError` (mapped to 404 by TrackingErrorFilter).
 *   - `{ status: 'provider_error', retryable }` -> throws
 *     `TrackingProviderUnavailableError(retryable)` (mapped to 503).
 *   - `{ status: 'synced', showId/movieId }` -> looks up an existing
 *     TrackedItem for (userId, showId/movieId) via the repository. If one
 *     already exists, returns it AS-IS (idempotent no-op — `create` is never
 *     called a second time; there is no 409 "already tracked" error, per
 *     InitialPrompt.md's tracking decision "un seul TrackedItem par
 *     (user, œuvre)" being enforced by making re-adding a no-op, not an
 *     error). Otherwise creates a new one with `status ?? 'PLANNED'`.
 * ============================================================================
 */

interface TrackedItemRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

const USER_ID = 'user-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildRecord(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return {
    id: 'tracked-item-1',
    userId: USER_ID,
    showId: 'show-1',
    movieId: null,
    status: 'PLANNED',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const trackedItemRepository = {
    findByUserAndShow: jest.fn(
      (_userId: string, _showId: string): Promise<TrackedItemRecord | null> => Promise.resolve(null),
    ),
    findByUserAndMovie: jest.fn(
      (_userId: string, _movieId: string): Promise<TrackedItemRecord | null> => Promise.resolve(null),
    ),
    create: jest.fn(
      (input: {
        userId: string;
        showId?: string;
        movieId?: string;
        status: string;
      }): Promise<TrackedItemRecord> =>
        Promise.resolve(
          buildRecord({
            userId: input.userId,
            showId: input.showId ?? null,
            movieId: input.movieId ?? null,
            status: input.status,
          }),
        ),
    ),
  };
  const getOrSyncShow = {
    execute: jest.fn(
      (_tmdbId: number): Promise<{ status: 'synced'; showId: string } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean }> =>
        Promise.resolve({ status: 'synced', showId: 'show-1' }),
    ),
  };
  const getMovieDetails = {
    execute: jest.fn(
      (_tmdbId: number): Promise<{ status: 'synced'; movieId: string } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean }> =>
        Promise.resolve({ status: 'synced', movieId: 'movie-1' }),
    ),
  };

  return { trackedItemRepository, getOrSyncShow, getMovieDetails };
}

function createUseCase(deps: ReturnType<typeof createDeps>): CreateTrackedItemUseCase {
  return new CreateTrackedItemUseCase(deps);
}

describe('CreateTrackedItemUseCase', () => {
  describe('a show, syncing successfully, not yet tracked', () => {
    it('should sync via getOrSyncShow, then create a new TrackedItem scoped to userId', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(1399);
      expect(deps.getMovieDetails.execute).not.toHaveBeenCalled();
      expect(deps.trackedItemRepository.findByUserAndShow).toHaveBeenCalledWith(USER_ID, 'show-1');
      expect(deps.trackedItemRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, showId: 'show-1', status: 'PLANNED' }),
      );
      expect(result.showId).toBe('show-1');
    });

    it('should default to PLANNED when no initial status is supplied', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      expect(deps.trackedItemRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'PLANNED' }),
      );
    });

    it('should respect an explicitly supplied initial status', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, tmdbId: 1399, mediaType: 'show', status: 'WATCHING' });

      expect(deps.trackedItemRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'WATCHING' }),
      );
    });
  });

  describe('a movie, syncing successfully, not yet tracked', () => {
    it('should sync via getMovieDetails (not getOrSyncShow) and create a new TrackedItem', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, tmdbId: 438631, mediaType: 'movie' });

      expect(deps.getMovieDetails.execute).toHaveBeenCalledWith(438631);
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
      expect(deps.trackedItemRepository.findByUserAndMovie).toHaveBeenCalledWith(USER_ID, 'movie-1');
      expect(deps.trackedItemRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, movieId: 'movie-1' }),
      );
      expect(result.movieId).toBe('movie-1');
    });
  });

  describe('idempotence — the (user, work) pair is already tracked', () => {
    it('should return the EXISTING TrackedItem for a show and never call create again (no duplicate)', async () => {
      const deps = createDeps();
      const existing = buildRecord({ id: 'existing-item', status: 'WATCHING' });
      deps.trackedItemRepository.findByUserAndShow.mockResolvedValue(existing);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      expect(result).toEqual(existing);
      expect(deps.trackedItemRepository.create).not.toHaveBeenCalled();
    });

    it('should return the EXISTING TrackedItem for a movie and never call create again (no duplicate)', async () => {
      const deps = createDeps();
      const existing = buildRecord({ id: 'existing-movie-item', showId: null, movieId: 'movie-1' });
      deps.trackedItemRepository.findByUserAndMovie.mockResolvedValue(existing);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, tmdbId: 438631, mediaType: 'movie' });

      expect(result).toEqual(existing);
      expect(deps.trackedItemRepository.create).not.toHaveBeenCalled();
    });

    it('should still call getOrSyncShow first (freshness), even when the item is already tracked', async () => {
      const deps = createDeps();
      deps.trackedItemRepository.findByUserAndShow.mockResolvedValue(buildRecord());
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(1399);
    });
  });

  describe('catalog reports not_found', () => {
    it('should throw TrackingMediaNotFoundError for a show and never touch the repository', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, tmdbId: 999999999, mediaType: 'show' }),
      ).rejects.toBeInstanceOf(TrackingMediaNotFoundError);
      expect(deps.trackedItemRepository.findByUserAndShow).not.toHaveBeenCalled();
      expect(deps.trackedItemRepository.create).not.toHaveBeenCalled();
    });

    it('should throw TrackingMediaNotFoundError for a movie', async () => {
      const deps = createDeps();
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, tmdbId: 999999999, mediaType: 'movie' }),
      ).rejects.toBeInstanceOf(TrackingMediaNotFoundError);
    });
  });

  describe('catalog reports provider_error', () => {
    it('should throw TrackingProviderUnavailableError, propagating retryable=true', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const result = useCase.execute({ userId: USER_ID, tmdbId: 1399, mediaType: 'show' });

      await expect(result).rejects.toBeInstanceOf(TrackingProviderUnavailableError);
      await expect(result).rejects.toMatchObject({ code: 'TMDB_UNAVAILABLE', retryable: true });
    });

    it('should throw TrackingProviderUnavailableError, propagating retryable=false', async () => {
      const deps = createDeps();
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const result = useCase.execute({ userId: USER_ID, tmdbId: 438631, mediaType: 'movie' });

      await expect(result).rejects.toBeInstanceOf(TrackingProviderUnavailableError);
      await expect(result).rejects.toMatchObject({ code: 'TMDB_UNAVAILABLE', retryable: false });
      expect(deps.trackedItemRepository.create).not.toHaveBeenCalled();
    });
  });
});

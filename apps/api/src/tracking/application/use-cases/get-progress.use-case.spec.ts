import { describe, expect, it, jest } from '@jest/globals';

import { TrackedItemNotFoundError } from '../../domain/errors.js';
import { GetProgressUseCase } from './get-progress.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/tracking/items/:trackedItemId/progress`. Delegates the
 * watched/total -> percent arithmetic to the pure `calculateShowProgress`
 * policy (see ../../domain/progress-policy.ts and its exhaustive spec,
 * including the totalEpisodes === 0 -> percent 0 guard).
 *
 * Expected contract:
 *
 *   interface TrackedItemRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null; status: TrackStatus;
 *   }
 *
 *   interface GetProgressTrackedItemReaderPort {
 *     findById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null>;
 *   }
 *
 *   interface GetProgressEpisodeCountReaderPort {
 *     countByShowId(showId: string): Promise<number>;
 *   }
 *
 *   interface GetProgressWatchCountReaderPort {
 *     countWatchedByUserAndShow(userId: string, showId: string): Promise<number>;
 *   }
 *
 *   type ProgressResult =
 *     | { mediaType: 'show'; watchedEpisodes: number; totalEpisodes: number; percent: number }
 *     | { mediaType: 'movie'; status: TrackStatus };
 *
 *   class GetProgressUseCase {
 *     constructor(deps: {
 *       trackedItemReader: GetProgressTrackedItemReaderPort;
 *       episodeCountReader: GetProgressEpisodeCountReaderPort;
 *       watchCountReader: GetProgressWatchCountReaderPort;
 *     });
 *     execute(input: { userId: string; trackedItemId: string }): Promise<ProgressResult>;
 *   }
 *
 * A movie's progress is its `TrackStatus` alone (InitialPrompt.md tracking
 * decision) — this use-case reads it directly off the TrackedItem row and
 * NEVER calls `episodeCountReader`/`watchCountReader` for a movie.
 * ============================================================================
 */

interface TrackedItemRecord {
  ignoredSeasons?: number[];
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  status: string;
}

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-other';
const SHOW_ID = 'show-1';

function buildShowItem(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return { id: 'tracked-item-1', userId: USER_ID, showId: SHOW_ID, movieId: null, status: 'WATCHING', ...overrides };
}

function buildMovieItem(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return {
    id: 'tracked-item-movie',
    userId: USER_ID,
    showId: null,
    movieId: 'movie-1',
    status: 'COMPLETED',
    ...overrides,
  };
}

function createDeps() {
  const trackedItemReader = {
    findById: jest.fn(
      (_trackedItemId: string, _userId: string): Promise<TrackedItemRecord | null> =>
        Promise.resolve(buildShowItem()),
    ),
  };
  const episodeCountReader = {
    countByShowId: jest.fn((_showId: string): Promise<number> => Promise.resolve(73)),
  };
  const watchCountReader = {
    countWatchedByUserAndShow: jest.fn(
      (_userId: string, _showId: string): Promise<number> => Promise.resolve(4),
    ),
  };

  return { trackedItemReader, episodeCountReader, watchCountReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetProgressUseCase {
  return new GetProgressUseCase(deps);
}

describe('GetProgressUseCase', () => {
  describe('a show', () => {
    it('passes exclusions to both counters and returns the preference', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(buildShowItem({ ignoredSeasons: [0] }));
      deps.episodeCountReader.countByShowId.mockResolvedValue(4);
      const result = await createUseCase(deps).execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });
      expect(deps.episodeCountReader.countByShowId).toHaveBeenCalledWith(SHOW_ID, [0]);
      expect(deps.watchCountReader.countWatchedByUserAndShow).toHaveBeenCalledWith(USER_ID, SHOW_ID, [0]);
      expect(result).toMatchObject({ ignoredSeasons: [0], percent: 100 });
    });

    it('should return watched/total/percent computed from the two count ports', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      expect(deps.episodeCountReader.countByShowId).toHaveBeenCalledWith(SHOW_ID, []);
      expect(deps.watchCountReader.countWatchedByUserAndShow).toHaveBeenCalledWith(USER_ID, SHOW_ID, []);
      expect(result).toEqual({ mediaType: 'show', watchedEpisodes: 4, totalEpisodes: 73, percent: 5.48 });
    });

    it('should return percent 0 (never NaN) when the show has 0 cached episodes', async () => {
      const deps = createDeps();
      deps.episodeCountReader.countByShowId.mockResolvedValue(0);
      deps.watchCountReader.countWatchedByUserAndShow.mockResolvedValue(0);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      expect(result).toEqual({ mediaType: 'show', watchedEpisodes: 0, totalEpisodes: 0, percent: 0 });
    });

    it('should return percent 100 when every episode has been watched', async () => {
      const deps = createDeps();
      deps.episodeCountReader.countByShowId.mockResolvedValue(10);
      deps.watchCountReader.countWatchedByUserAndShow.mockResolvedValue(10);
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      expect(result).toMatchObject({ percent: 100 });
    });
  });

  describe('a movie', () => {
    it('should return the status alone, never a percent, and never call the episode-count ports', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(buildMovieItem());
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-movie' });

      expect(result).toEqual({ mediaType: 'movie', status: 'COMPLETED' });
      expect(deps.episodeCountReader.countByShowId).not.toHaveBeenCalled();
      expect(deps.watchCountReader.countWatchedByUserAndShow).not.toHaveBeenCalled();
    });
  });

  describe('ownership', () => {
    it('should throw TrackedItemNotFoundError when no such tracked item exists', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, trackedItemId: 'missing' }),
      ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
    });

    it('should throw TrackedItemNotFoundError (never 403) when the tracked item belongs to a different user', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(buildShowItem({ userId: OTHER_USER_ID }));
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' }),
      ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
      expect(deps.episodeCountReader.countByShowId).not.toHaveBeenCalled();
    });
  });
});

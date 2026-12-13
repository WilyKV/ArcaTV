import { describe, expect, it, jest } from '@jest/globals';

import { TrackedItemNotFoundError } from '../../domain/errors.js';
import { GetWatchedEpisodesUseCase } from './get-watched-episodes.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/tracking/items/:trackedItemId/watched-episodes` — tranche
 * 1 of the "fiche série épisodes enrichie" epic (accordion with a ✓ per
 * episode + "X/Y" per season on the frontend). Deliberately thin: unlike
 * `GetNextEpisodeUseCase` it does NOT need the full episode list or the
 * next-episode-policy — it only needs ownership + the existing
 * `findWatchedEpisodeIds(userId, showId)` repository method, wrapped behind a
 * narrow reader port (mirrors `GetNextEpisodeWatchReaderPort`) so this
 * use-case never touches Prisma directly.
 *
 * Expected contract:
 *
 *   interface TrackedItemRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null;
 *   }
 *
 *   interface GetWatchedEpisodesTrackedItemReaderPort {
 *     findById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null>;
 *   }
 *
 *   interface GetWatchedEpisodesWatchReaderPort {
 *     findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
 *   }
 *
 *   class GetWatchedEpisodesUseCase {
 *     constructor(deps: {
 *       trackedItemReader: GetWatchedEpisodesTrackedItemReaderPort;
 *       watchReader: GetWatchedEpisodesWatchReaderPort;
 *     });
 *     execute(input: { userId: string; trackedItemId: string }): Promise<string[]>;
 *   }
 *
 * DECISION (movie tracked item, no showId): returns an EMPTY array, WITHOUT
 * ever calling `watchReader.findWatchedEpisodeIds` — mirrors
 * `GetNextEpisodeUseCase`'s `record.showId === null` short-circuit (see
 * get-next-episode.use-case.ts) rather than throwing. "A movie has no
 * episodes" is a valid, empty state for this endpoint, not an error — the
 * frontend's accordion simply renders nothing, exactly like
 * `nextEpisodeResponseSchema`'s `episode: null` is a valid state rather than
 * a 404. Kept consistent with `GetProgressUseCase`'s sibling movie branch too
 * (never calls the show-only ports for a movie).
 * ============================================================================
 */

interface TrackedItemRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
}

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-other';
const SHOW_ID = 'show-1';

function buildShowItem(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return { id: 'tracked-item-1', userId: USER_ID, showId: SHOW_ID, movieId: null, ...overrides };
}

function buildMovieItem(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return { id: 'tracked-item-movie', userId: USER_ID, showId: null, movieId: 'movie-1', ...overrides };
}

function createDeps() {
  const trackedItemReader = {
    findById: jest.fn(
      (_trackedItemId: string, _userId: string): Promise<TrackedItemRecord | null> =>
        Promise.resolve(buildShowItem()),
    ),
  };
  const watchReader = {
    findWatchedEpisodeIds: jest.fn(
      (_userId: string, _showId: string): Promise<ReadonlySet<string>> =>
        Promise.resolve(new Set(['episode-1', 'episode-2'])),
    ),
  };

  return { trackedItemReader, watchReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetWatchedEpisodesUseCase {
  return new GetWatchedEpisodesUseCase(deps);
}

describe('GetWatchedEpisodesUseCase', () => {
  describe('a show', () => {
    it('should return the watched episode ids from the watch-reader port', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      expect(deps.watchReader.findWatchedEpisodeIds).toHaveBeenCalledWith(USER_ID, SHOW_ID);
      expect(result.sort()).toEqual(['episode-1', 'episode-2']);
    });

    it('should return an empty array when nothing has been watched yet', async () => {
      const deps = createDeps();
      deps.watchReader.findWatchedEpisodeIds.mockResolvedValue(new Set());
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

      expect(result).toEqual([]);
    });
  });

  describe('a movie', () => {
    it('should return an empty array without ever calling the watch-reader port', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(buildMovieItem());
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-movie' });

      expect(result).toEqual([]);
      expect(deps.watchReader.findWatchedEpisodeIds).not.toHaveBeenCalled();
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
      expect(deps.watchReader.findWatchedEpisodeIds).not.toHaveBeenCalled();
    });

    it('should throw TrackedItemNotFoundError (never 403) when the tracked item belongs to a different user', async () => {
      const deps = createDeps();
      deps.trackedItemReader.findById.mockResolvedValue(buildShowItem({ userId: OTHER_USER_ID }));
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' }),
      ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
      expect(deps.watchReader.findWatchedEpisodeIds).not.toHaveBeenCalled();
    });
  });
});

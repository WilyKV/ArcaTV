import { describe, expect, it, jest } from '@jest/globals';

import { TrackedItemNotFoundError } from '../../domain/errors.js';
import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { GetNextEpisodeUseCase } from './get-next-episode.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/tracking/items/:trackedItemId/next-episode`. Delegates
 * the actual selection to the pure `selectNextEpisode` policy (see
 * ../../domain/next-episode-policy.ts and its exhaustive spec) — this
 * use-case's own responsibility is ownership + fetching the right data for
 * the policy to run on.
 *
 * Expected contract:
 *
 *   interface TrackedItemRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null; status: TrackStatus;
 *   }
 *
 *   interface GetNextEpisodeTrackedItemReaderPort {
 *     findById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null>;
 *   }
 *
 *   interface GetNextEpisodeEpisodeReaderPort {
 *     findAllByShowId(showId: string): Promise<EpisodeCandidate[]>;
 *   }
 *
 *   interface GetNextEpisodeWatchReaderPort {
 *     findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
 *   }
 *
 *   interface ClockPort { now(): Date }
 *
 *   class GetNextEpisodeUseCase {
 *     constructor(deps: {
 *       trackedItemReader: GetNextEpisodeTrackedItemReaderPort;
 *       episodeReader: GetNextEpisodeEpisodeReaderPort;
 *       episodeWatchReader: GetNextEpisodeWatchReaderPort;
 *       clock: ClockPort;
 *     });
 *     execute(input: { userId: string; trackedItemId: string }): Promise<EpisodeCandidate | null>;
 *   }
 *
 * Ownership: same 404-not-403 rule as every other tracking use-case. A
 * MOVIE TrackedItem has no "next episode" concept at all — this use-case
 * returns `null` immediately for a movie, WITHOUT ever calling
 * `episodeReader`/`episodeWatchReader` (there is nothing to look up).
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
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildShowItem(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return {
    id: 'tracked-item-1',
    userId: USER_ID,
    showId: SHOW_ID,
    movieId: null,
    status: 'WATCHING',
    ...overrides,
  };
}

function episode(overrides: Partial<EpisodeCandidate> = {}): EpisodeCandidate {
  return { id: 'e1', seasonNumber: 1, episodeNumber: 1, airDate: null, ...overrides };
}

function createDeps() {
  const trackedItemReader = {
    findById: jest.fn(
      (_trackedItemId: string, _userId: string): Promise<TrackedItemRecord | null> =>
        Promise.resolve(buildShowItem()),
    ),
  };
  const episodeReader = {
    findAllByShowId: jest.fn(
      (_showId: string): Promise<EpisodeCandidate[]> =>
        Promise.resolve([episode({ id: 'e1', episodeNumber: 1 }), episode({ id: 'e2', episodeNumber: 2 })]),
    ),
  };
  const episodeWatchReader = {
    findWatchedEpisodeIds: jest.fn(
      (_userId: string, _showId: string): Promise<ReadonlySet<string>> => Promise.resolve(new Set(['e1'])),
    ),
  };
  const clock = { now: jest.fn((): Date => NOW) };

  return { trackedItemReader, episodeReader, episodeWatchReader, clock };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetNextEpisodeUseCase {
  return new GetNextEpisodeUseCase(deps);
}

describe('GetNextEpisodeUseCase', () => {
  it('never suggests ignored seasons', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue(buildShowItem({ ignoredSeasons: [1] }));
    const result = await createUseCase(deps).execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });
    expect(result).toBeNull();
  });

  it('should return the next unwatched episode for a tracked show, scoped to the caller', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

    expect(deps.episodeReader.findAllByShowId).toHaveBeenCalledWith(SHOW_ID);
    expect(deps.episodeWatchReader.findWatchedEpisodeIds).toHaveBeenCalledWith(USER_ID, SHOW_ID);
    expect(result?.id).toBe('e2');
  });

  it('should return null (an explicit valid state) when every episode has been watched', async () => {
    const deps = createDeps();
    deps.episodeWatchReader.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1', 'e2']));
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

    expect(result).toBeNull();
  });

  it('should exclude a strictly-future-dated episode via the shared next-episode policy', async () => {
    const deps = createDeps();
    const futureDate = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    deps.episodeReader.findAllByShowId.mockResolvedValue([
      episode({ id: 'e1', episodeNumber: 1 }),
      episode({ id: 'e2', episodeNumber: 2, airDate: futureDate }),
    ]);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1' });

    expect(result).toBeNull();
  });

  it('should return null immediately for a movie TrackedItem, without reading episodes or watch history', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue({
      id: 'tracked-item-movie',
      userId: USER_ID,
      showId: null,
      movieId: 'movie-1',
      status: 'COMPLETED',
    });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-movie' });

    expect(result).toBeNull();
    expect(deps.episodeReader.findAllByShowId).not.toHaveBeenCalled();
    expect(deps.episodeWatchReader.findWatchedEpisodeIds).not.toHaveBeenCalled();
  });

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
    expect(deps.episodeReader.findAllByShowId).not.toHaveBeenCalled();
  });
});

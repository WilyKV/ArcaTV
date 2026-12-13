import { describe, expect, it, jest } from '@jest/globals';

import { TrackedItemNotFoundError } from '../../domain/errors.js';
import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { MarkSeasonWatchedUseCase } from './mark-season-watched.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `POST /api/v1/tracking/items/:trackedItemId/seasons/:seasonNumber/watched`.
 * Bulk-marks every not-yet-watched episode of one season as watched, in a
 * SINGLE DB transaction (apps/api/test/tracking.integration-spec.ts asserts
 * the transactional all-or-nothing behavior against a real Postgres) and
 * naturally idempotently (re-running it after every episode is already
 * watched marks 0 more — never duplicates an EpisodeWatch row, since the
 * underlying write is keyed by the same UNIQUE(user_id, episode_id)
 * constraint MarkEpisodeWatchedUseCase relies on).
 *
 * Expected contract:
 *
 *   interface TrackedItemRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null;
 *   }
 *
 *   interface MarkSeasonWatchedTrackedItemReaderPort {
 *     findById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null>;
 *   }
 *
 *   interface MarkSeasonWatchedEpisodeReaderPort {
 *     findBySeasonNumber(showId: string, seasonNumber: number): Promise<EpisodeCandidate[]>;
 *   }
 *
 *   interface MarkSeasonWatchedRepositoryPort {
 *     findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
 *     // Wraps every upsert in one Prisma `$transaction` — see
 *     // tracking.integration-spec.ts for the real-DB assertion.
 *     markManyWatched(input: { userId: string; episodeIds: string[]; watchedAt: Date }): Promise<void>;
 *   }
 *
 *   interface ClockPort { now(): Date }
 *
 *   class MarkSeasonWatchedUseCase {
 *     constructor(deps: {
 *       trackedItemReader: MarkSeasonWatchedTrackedItemReaderPort;
 *       episodeReader: MarkSeasonWatchedEpisodeReaderPort;
 *       episodeWatchRepository: MarkSeasonWatchedRepositoryPort;
 *       clock: ClockPort;
 *     });
 *     execute(input: {
 *       userId: string;
 *       trackedItemId: string;
 *       seasonNumber: number;
 *     }): Promise<{ markedCount: number }>;
 *   }
 *
 * A movie TrackedItem has no seasons: this use-case returns
 * `{ markedCount: 0 }` immediately for one, without ever calling
 * `episodeReader`/`episodeWatchRepository` — nothing to mark.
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
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildShowItem(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return { id: 'tracked-item-1', userId: USER_ID, showId: SHOW_ID, movieId: null, ...overrides };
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
    findBySeasonNumber: jest.fn(
      (_showId: string, _seasonNumber: number): Promise<EpisodeCandidate[]> =>
        Promise.resolve([
          episode({ id: 'e1', episodeNumber: 1 }),
          episode({ id: 'e2', episodeNumber: 2 }),
          episode({ id: 'e3', episodeNumber: 3 }),
        ]),
    ),
  };
  const episodeWatchRepository = {
    findWatchedEpisodeIds: jest.fn(
      (_userId: string, _showId: string): Promise<ReadonlySet<string>> => Promise.resolve(new Set<string>()),
    ),
    markManyWatched: jest.fn(
      (_input: { userId: string; episodeIds: string[]; watchedAt: Date }): Promise<void> =>
        Promise.resolve(undefined),
    ),
  };
  const clock = { now: jest.fn((): Date => NOW) };

  return { trackedItemReader, episodeReader, episodeWatchRepository, clock };
}

function createUseCase(deps: ReturnType<typeof createDeps>): MarkSeasonWatchedUseCase {
  return new MarkSeasonWatchedUseCase(deps);
}

describe('MarkSeasonWatchedUseCase', () => {
  it('should mark every unwatched episode of the season and report the count', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', seasonNumber: 1 });

    expect(deps.episodeReader.findBySeasonNumber).toHaveBeenCalledWith(SHOW_ID, 1);
    expect(deps.episodeWatchRepository.markManyWatched).toHaveBeenCalledWith({
      userId: USER_ID,
      episodeIds: ['e1', 'e2', 'e3'],
      watchedAt: NOW,
    });
    expect(result).toEqual({ markedCount: 3 });
  });

  it('should exclude already-watched episodes from the batch', async () => {
    const deps = createDeps();
    deps.episodeWatchRepository.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1']));
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', seasonNumber: 1 });

    expect(deps.episodeWatchRepository.markManyWatched).toHaveBeenCalledWith(
      expect.objectContaining({ episodeIds: ['e2', 'e3'] }),
    );
    expect(result).toEqual({ markedCount: 2 });
  });

  it('should be idempotent: marking a fully-watched season again marks 0 more and skips the write entirely', async () => {
    const deps = createDeps();
    deps.episodeWatchRepository.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1', 'e2', 'e3']));
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', seasonNumber: 1 });

    expect(result).toEqual({ markedCount: 0 });
    expect(deps.episodeWatchRepository.markManyWatched).not.toHaveBeenCalled();
  });

  it('should return markedCount 0 immediately for a movie TrackedItem, without reading episodes', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue({
      id: 'tracked-item-movie',
      userId: USER_ID,
      showId: null,
      movieId: 'movie-1',
    });
    const useCase = createUseCase(deps);

    const result = await useCase.execute({
      userId: USER_ID,
      trackedItemId: 'tracked-item-movie',
      seasonNumber: 1,
    });

    expect(result).toEqual({ markedCount: 0 });
    expect(deps.episodeReader.findBySeasonNumber).not.toHaveBeenCalled();
  });

  it('should throw TrackedItemNotFoundError when no such tracked item exists', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: USER_ID, trackedItemId: 'missing', seasonNumber: 1 }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
  });

  it('should throw TrackedItemNotFoundError (never 403) when the tracked item belongs to a different user', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue(buildShowItem({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', seasonNumber: 1 }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
    expect(deps.episodeReader.findBySeasonNumber).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, jest } from '@jest/globals';

import { EpisodeNotFoundError, TrackedItemNotFoundError } from '../../domain/errors.js';
import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { MarkUpToEpisodeUseCase } from './mark-up-to-episode.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `POST /api/v1/tracking/items/:trackedItemId/episodes/:episodeId/watched-up-to`.
 * Bulk-marks every unwatched episode ordered at or BEFORE the target episode
 * (by (seasonNumber, episodeNumber) — the same broadcast order
 * next-episode-policy.ts sorts by), inclusive of the target itself, in one
 * transaction. Naturally idempotent, exactly like MarkSeasonWatchedUseCase.
 *
 * Expected contract:
 *
 *   interface TrackedItemRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null;
 *   }
 *
 *   interface MarkUpToEpisodeTrackedItemReaderPort {
 *     findById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null>;
 *   }
 *
 *   interface MarkUpToEpisodeEpisodeReaderPort {
 *     findAllByShowId(showId: string): Promise<EpisodeCandidate[]>;
 *   }
 *
 *   interface MarkUpToEpisodeRepositoryPort {
 *     findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
 *     markManyWatched(input: { userId: string; episodeIds: string[]; watchedAt: Date }): Promise<void>;
 *   }
 *
 *   interface ClockPort { now(): Date }
 *
 *   class MarkUpToEpisodeUseCase {
 *     constructor(deps: {
 *       trackedItemReader: MarkUpToEpisodeTrackedItemReaderPort;
 *       episodeReader: MarkUpToEpisodeEpisodeReaderPort;
 *       episodeWatchRepository: MarkUpToEpisodeRepositoryPort;
 *       clock: ClockPort;
 *     });
 *     execute(input: {
 *       userId: string;
 *       trackedItemId: string;
 *       episodeId: string;
 *     }): Promise<{ markedCount: number }>;
 *   }
 *
 * `episodeId` must belong to the SAME show as the TrackedItem — if it is not
 * found among that show's episodes at all, throw `EpisodeNotFoundError`
 * (distinct from TrackedItemNotFoundError).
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

const ALL_EPISODES: EpisodeCandidate[] = [
  episode({ id: 'e1', seasonNumber: 1, episodeNumber: 1 }),
  episode({ id: 'e2', seasonNumber: 1, episodeNumber: 2 }),
  episode({ id: 'e3', seasonNumber: 2, episodeNumber: 1 }),
  episode({ id: 'e4', seasonNumber: 2, episodeNumber: 2 }),
];

function createDeps() {
  const trackedItemReader = {
    findById: jest.fn(
      (_trackedItemId: string, _userId: string): Promise<TrackedItemRecord | null> =>
        Promise.resolve(buildShowItem()),
    ),
  };
  const episodeReader = {
    findAllByShowId: jest.fn((_showId: string): Promise<EpisodeCandidate[]> => Promise.resolve([...ALL_EPISODES])),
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

function createUseCase(deps: ReturnType<typeof createDeps>): MarkUpToEpisodeUseCase {
  return new MarkUpToEpisodeUseCase(deps);
}

describe('MarkUpToEpisodeUseCase', () => {
  it('should mark every episode at or before the target (in broadcast order), inclusive, and none after', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    // Target is S2E1 ("e3") — should mark e1, e2, e3 but NOT e4 (S2E2, after the target).
    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', episodeId: 'e3' });

    expect(deps.episodeWatchRepository.markManyWatched).toHaveBeenCalledWith({
      userId: USER_ID,
      episodeIds: ['e1', 'e2', 'e3'],
      watchedAt: NOW,
    });
    expect(result).toEqual({ markedCount: 3 });
  });

  it('should exclude already-watched episodes from the batch, while still respecting the up-to boundary', async () => {
    const deps = createDeps();
    deps.episodeWatchRepository.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1']));
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', episodeId: 'e3' });

    expect(deps.episodeWatchRepository.markManyWatched).toHaveBeenCalledWith(
      expect.objectContaining({ episodeIds: ['e2', 'e3'] }),
    );
    expect(result).toEqual({ markedCount: 2 });
  });

  it('should be idempotent: marking up to an episode that is already fully caught up marks 0 more', async () => {
    const deps = createDeps();
    deps.episodeWatchRepository.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1', 'e2', 'e3']));
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', episodeId: 'e3' });

    expect(result).toEqual({ markedCount: 0 });
    expect(deps.episodeWatchRepository.markManyWatched).not.toHaveBeenCalled();
  });

  it('should throw EpisodeNotFoundError when the target episode does not belong to this show', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', episodeId: 'no-such-episode' }),
    ).rejects.toBeInstanceOf(EpisodeNotFoundError);
    expect(deps.episodeWatchRepository.markManyWatched).not.toHaveBeenCalled();
  });

  it('should throw TrackedItemNotFoundError when no such tracked item exists', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: USER_ID, trackedItemId: 'missing', episodeId: 'e3' }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
  });

  it('should throw TrackedItemNotFoundError (never 403) when the tracked item belongs to a different user', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue(buildShowItem({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: USER_ID, trackedItemId: 'tracked-item-1', episodeId: 'e3' }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
    expect(deps.episodeReader.findAllByShowId).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, jest } from '@jest/globals';

import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { MarkShowWatchedUseCase } from './mark-show-watched.use-case.js';
import { TrackedItemNotFoundError } from '../../domain/errors.js';

const USER_ID = 'user-1';
const TRACKED_ITEM_ID = 'ti-1';
const SHOW_ID = 'show-1';
const NOW = new Date('2026-07-13T10:00:00.000Z');

function episode(id: string, seasonNumber: number, episodeNumber: number): EpisodeCandidate {
  return { id, seasonNumber, episodeNumber, airDate: null, title: null };
}

function createDeps(showId: string | null = SHOW_ID) {
  return {
    trackedItemReader: {
      findById: jest.fn<
        (
          id: string,
          userId: string,
        ) => Promise<{ id: string; userId: string; showId: string | null; movieId: null } | null>
      >(() => Promise.resolve({ id: TRACKED_ITEM_ID, userId: USER_ID, showId, movieId: null })),
    },
    episodeReader: { findAllByShowId: jest.fn<(showId: string) => Promise<EpisodeCandidate[]>>() },
    episodeWatchRepository: {
      findWatchedEpisodeIds: jest.fn<(userId: string, showId: string) => Promise<ReadonlySet<string>>>(),
      markManyWatched: jest.fn<(input: { userId: string; episodeIds: string[]; watchedAt: Date }) => Promise<void>>(),
    },
    clock: { now: jest.fn<() => Date>(() => NOW) },
  };
}

describe('MarkShowWatchedUseCase', () => {
  it('marks every not-yet-watched episode of the show in one bulk call', async () => {
    const deps = createDeps();
    deps.episodeReader.findAllByShowId.mockResolvedValue([
      episode('e1', 1, 1),
      episode('e2', 1, 2),
      episode('e3', 2, 1),
    ]);
    deps.episodeWatchRepository.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1']));
    deps.episodeWatchRepository.markManyWatched.mockResolvedValue(undefined);

    const result = await new MarkShowWatchedUseCase(deps).execute({ userId: USER_ID, trackedItemId: TRACKED_ITEM_ID });

    expect(deps.episodeWatchRepository.markManyWatched).toHaveBeenCalledWith({
      userId: USER_ID,
      episodeIds: ['e2', 'e3'],
      watchedAt: NOW,
    });
    expect(result).toEqual({ markedCount: 2 });
  });

  it('is a no-op (markedCount 0) when everything is already watched', async () => {
    const deps = createDeps();
    deps.episodeReader.findAllByShowId.mockResolvedValue([episode('e1', 1, 1)]);
    deps.episodeWatchRepository.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1']));

    const result = await new MarkShowWatchedUseCase(deps).execute({ userId: USER_ID, trackedItemId: TRACKED_ITEM_ID });

    expect(deps.episodeWatchRepository.markManyWatched).not.toHaveBeenCalled();
    expect(result).toEqual({ markedCount: 0 });
  });

  it('returns markedCount 0 for a movie tracked item (no episodes)', async () => {
    const deps = createDeps(null);

    const result = await new MarkShowWatchedUseCase(deps).execute({ userId: USER_ID, trackedItemId: TRACKED_ITEM_ID });

    expect(deps.episodeReader.findAllByShowId).not.toHaveBeenCalled();
    expect(result).toEqual({ markedCount: 0 });
  });

  it('throws TrackedItemNotFoundError when the item is missing or not owned', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue(null);

    await expect(
      new MarkShowWatchedUseCase(deps).execute({ userId: USER_ID, trackedItemId: TRACKED_ITEM_ID }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
  });
});

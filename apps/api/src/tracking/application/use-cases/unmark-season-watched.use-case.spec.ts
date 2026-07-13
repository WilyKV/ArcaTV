import { describe, expect, it, jest } from '@jest/globals';

import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { UnmarkSeasonWatchedUseCase } from './unmark-season-watched.use-case.js';
import { TrackedItemNotFoundError } from '../../domain/errors.js';

const USER_ID = 'user-1';
const TRACKED_ITEM_ID = 'ti-1';
const SHOW_ID = 'show-1';

function episode(id: string, episodeNumber: number): EpisodeCandidate {
  return { id, seasonNumber: 1, episodeNumber, airDate: null, title: null };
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
    episodeReader: {
      findBySeasonNumber: jest.fn<(showId: string, seasonNumber: number) => Promise<EpisodeCandidate[]>>(),
    },
    episodeWatchRepository: {
      findWatchedEpisodeIds: jest.fn<(userId: string, showId: string) => Promise<ReadonlySet<string>>>(),
      deleteManyWatched: jest.fn<(input: { userId: string; episodeIds: string[] }) => Promise<void>>(),
    },
  };
}

describe('UnmarkSeasonWatchedUseCase', () => {
  it('deletes the watch mark only from the season episodes that were watched', async () => {
    const deps = createDeps();
    deps.episodeReader.findBySeasonNumber.mockResolvedValue([episode('e1', 1), episode('e2', 2)]);
    deps.episodeWatchRepository.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1']));
    deps.episodeWatchRepository.deleteManyWatched.mockResolvedValue(undefined);

    const result = await new UnmarkSeasonWatchedUseCase(deps).execute({
      userId: USER_ID,
      trackedItemId: TRACKED_ITEM_ID,
      seasonNumber: 1,
    });

    expect(deps.episodeWatchRepository.deleteManyWatched).toHaveBeenCalledWith({ userId: USER_ID, episodeIds: ['e1'] });
    expect(result).toEqual({ markedCount: 1 });
  });

  it('is a no-op when nothing in the season is watched', async () => {
    const deps = createDeps();
    deps.episodeReader.findBySeasonNumber.mockResolvedValue([episode('e1', 1)]);
    deps.episodeWatchRepository.findWatchedEpisodeIds.mockResolvedValue(new Set());

    const result = await new UnmarkSeasonWatchedUseCase(deps).execute({
      userId: USER_ID,
      trackedItemId: TRACKED_ITEM_ID,
      seasonNumber: 1,
    });

    expect(deps.episodeWatchRepository.deleteManyWatched).not.toHaveBeenCalled();
    expect(result).toEqual({ markedCount: 0 });
  });

  it('returns 0 for a movie tracked item', async () => {
    const deps = createDeps(null);

    const result = await new UnmarkSeasonWatchedUseCase(deps).execute({
      userId: USER_ID,
      trackedItemId: TRACKED_ITEM_ID,
      seasonNumber: 1,
    });

    expect(result).toEqual({ markedCount: 0 });
    expect(deps.episodeReader.findBySeasonNumber).not.toHaveBeenCalled();
  });

  it('throws when the tracked item is missing or not owned', async () => {
    const deps = createDeps();
    deps.trackedItemReader.findById.mockResolvedValue(null);

    await expect(
      new UnmarkSeasonWatchedUseCase(deps).execute({ userId: USER_ID, trackedItemId: TRACKED_ITEM_ID, seasonNumber: 1 }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
  });
});

import { describe, expect, it, jest } from '@jest/globals';

import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import {
  UnmarkShowWatchedUseCase,
  type UnmarkShowWatchedEpisodeReaderPort,
  type UnmarkShowWatchedRepositoryPort,
  type UnmarkShowWatchedTrackedItemReaderPort,
} from './unmark-show-watched.use-case.js';

const USER = 'user-1';

function episode(id: string): EpisodeCandidate {
  return { id, seasonNumber: 1, episodeNumber: Number(id.at(-1)), airDate: null };
}

function createDeps(options: {
  showId: string | null;
  episodes: EpisodeCandidate[];
  watched: string[];
}) {
  const trackedItemReader: UnmarkShowWatchedTrackedItemReaderPort = {
    findById: jest.fn<UnmarkShowWatchedTrackedItemReaderPort['findById']>(() =>
      Promise.resolve({ id: 'ti-1', userId: USER, showId: options.showId, movieId: null }),
    ),
  };
  const findAllByShowId = jest.fn<UnmarkShowWatchedEpisodeReaderPort['findAllByShowId']>(() =>
    Promise.resolve(options.episodes),
  );
  const episodeReader: UnmarkShowWatchedEpisodeReaderPort = { findAllByShowId };
  const deleteManyWatched = jest.fn<UnmarkShowWatchedRepositoryPort['deleteManyWatched']>(() => Promise.resolve());
  const episodeWatchRepository: UnmarkShowWatchedRepositoryPort = {
    findWatchedEpisodeIds: jest.fn<UnmarkShowWatchedRepositoryPort['findWatchedEpisodeIds']>(() =>
      Promise.resolve(new Set(options.watched)),
    ),
    deleteManyWatched,
  };
  return { trackedItemReader, episodeReader, episodeWatchRepository, deleteManyWatched, findAllByShowId };
}

describe('UnmarkShowWatchedUseCase', () => {
  it('deletes only the previously-watched episodes of the show and reports the count', async () => {
    const deps = createDeps({ showId: 'show-1', episodes: [episode('e1'), episode('e2'), episode('e3')], watched: ['e1', 'e3'] });
    const result = await new UnmarkShowWatchedUseCase(deps).execute({ userId: USER, trackedItemId: 'ti-1' });

    expect(result).toEqual({ markedCount: 2 });
    expect(deps.deleteManyWatched).toHaveBeenCalledWith({ userId: USER, episodeIds: ['e1', 'e3'] });
  });

  it('is a no-op when nothing is watched', async () => {
    const deps = createDeps({ showId: 'show-1', episodes: [episode('e1')], watched: [] });
    const result = await new UnmarkShowWatchedUseCase(deps).execute({ userId: USER, trackedItemId: 'ti-1' });

    expect(result).toEqual({ markedCount: 0 });
    expect(deps.deleteManyWatched).not.toHaveBeenCalled();
  });

  it('returns 0 for a movie tracked item (no show)', async () => {
    const deps = createDeps({ showId: null, episodes: [], watched: [] });
    const result = await new UnmarkShowWatchedUseCase(deps).execute({ userId: USER, trackedItemId: 'ti-1' });

    expect(result).toEqual({ markedCount: 0 });
    expect(deps.findAllByShowId).not.toHaveBeenCalled();
  });
});

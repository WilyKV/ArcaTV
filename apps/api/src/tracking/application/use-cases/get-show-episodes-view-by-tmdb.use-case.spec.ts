import { describe, expect, it, jest } from '@jest/globals';

import type { ShowEpisodeRow } from './get-show-episodes-view.use-case.js';
import { GetShowEpisodesViewByTmdbUseCase } from './get-show-episodes-view-by-tmdb.use-case.js';

const USER_ID = 'user-1';
const TMDB_ID = 1399;
const SHOW_ID = 'show-1';

function row(id: string, seasonNumber: number, episodeNumber: number): ShowEpisodeRow {
  return { id, seasonNumber, episodeNumber, title: null, airDate: null };
}

function createDeps() {
  return {
    showReader: { findShowIdByTmdbId: jest.fn<(tmdbId: number) => Promise<string | null>>() },
    episodesReader: { findEpisodesByShow: jest.fn<(showId: string) => Promise<ShowEpisodeRow[]>>() },
    watchReader: {
      findWatchedEpisodeIds: jest.fn<(userId: string, showId: string) => Promise<ReadonlySet<string>>>(),
    },
  };
}

describe('GetShowEpisodesViewByTmdbUseCase', () => {
  it('resolves the show by tmdbId and assembles seasons merged with watch status', async () => {
    const deps = createDeps();
    deps.showReader.findShowIdByTmdbId.mockResolvedValue(SHOW_ID);
    deps.episodesReader.findEpisodesByShow.mockResolvedValue([row('e1', 1, 1), row('e2', 1, 2)]);
    deps.watchReader.findWatchedEpisodeIds.mockResolvedValue(new Set(['e1']));

    const result = await new GetShowEpisodesViewByTmdbUseCase(deps).execute({ userId: USER_ID, tmdbId: TMDB_ID });

    expect(deps.showReader.findShowIdByTmdbId).toHaveBeenCalledWith(TMDB_ID);
    expect(deps.watchReader.findWatchedEpisodeIds).toHaveBeenCalledWith(USER_ID, SHOW_ID);
    expect(result.seasons).toHaveLength(1);
    expect(result.seasons[0]).toMatchObject({ seasonNumber: 1, watchedCount: 1, totalCount: 2, isComplete: false });
    expect(result.seasons[0]?.episodes.map((e) => e.watched)).toEqual([true, false]);
  });

  it('returns an empty seasons list for an unknown tmdbId (no 404)', async () => {
    const deps = createDeps();
    deps.showReader.findShowIdByTmdbId.mockResolvedValue(null);

    const result = await new GetShowEpisodesViewByTmdbUseCase(deps).execute({ userId: USER_ID, tmdbId: TMDB_ID });

    expect(result).toEqual({ seasons: [] });
    expect(deps.episodesReader.findEpisodesByShow).not.toHaveBeenCalled();
  });
});

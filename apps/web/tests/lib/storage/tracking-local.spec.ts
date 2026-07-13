/**
 * Local tracking read/write models — end-to-end over the real local store, with
 * the catalog API mocked. Verifies the client reproduces the server's read
 * shapes (progress, episodes view, stats, upcoming) from on-device marks.
 */
import { TrackStatus, type MovieAggregate, type ShowAggregate } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const catalogApiMocks = vi.hoisted(() => ({
  getShow: vi.fn<(tmdbId: number) => Promise<ShowAggregate>>(),
  getMovie: vi.fn<(tmdbId: number) => Promise<MovieAggregate>>(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

import * as local from '../../../src/lib/storage/local/tracking/tracking-local.js';
import { makeLocalEpisodeId } from '../../../src/lib/storage/local/tracking/episode-id.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function show(tmdbId: number, title: string): ShowAggregate {
  return {
    show: { tmdbId, tvdbId: null, imdbId: null, title, originalTitle: null, overview: null, posterPath: '/p.jpg', firstAirDate: null },
    seasons: [
      {
        season: { tmdbId: null, seasonNumber: 1, title: null, overview: null, posterPath: null, airDate: null },
        episodes: [
          { tmdbId: null, episodeNumber: 1, title: 'E1', overview: null, airDate: '2020-01-01', runtimeMinutes: 42 },
          { tmdbId: null, episodeNumber: 2, title: 'E2', overview: null, airDate: '2020-01-08', runtimeMinutes: 42 },
        ],
      },
      {
        season: { tmdbId: null, seasonNumber: 0, title: null, overview: null, posterPath: null, airDate: null },
        episodes: [{ tmdbId: null, episodeNumber: 1, title: 'Special', overview: null, airDate: null, runtimeMinutes: 10 }],
      },
    ],
  };
}

function movie(tmdbId: number, title: string, runtime: number | null): MovieAggregate {
  return {
    movie: { tmdbId, imdbId: null, title, originalTitle: null, overview: null, posterPath: null, releaseDate: null, runtimeMinutes: runtime },
  };
}

describe('tracking-local read models', () => {
  beforeEach(() => {
    localStorage.clear();
    catalogApiMocks.getShow.mockImplementation((tmdbId) => Promise.resolve(show(tmdbId, `Show ${tmdbId}`)));
    catalogApiMocks.getMovie.mockImplementation((tmdbId) => Promise.resolve(movie(tmdbId, `Movie ${tmdbId}`, 120)));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('computes show progress from local watch marks', async () => {
    const item = local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    local.markEpisodeWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 }));

    const progress = await local.getProgress(USER, item.id);
    expect(progress).toEqual({ mediaType: 'show', watchedEpisodes: 1, totalEpisodes: 3, percent: 33.33 });
  });

  it('returns movie progress as status only', async () => {
    const item = local.addTrackedItem(USER, { tmdbId: 603, mediaType: 'movie', status: TrackStatus.COMPLETED });
    await expect(local.getProgress(USER, item.id)).resolves.toEqual({ mediaType: 'movie', status: TrackStatus.COMPLETED });
  });

  it('marks a whole season and reports markedCount, then reflects it in the episodes view', async () => {
    const item = local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });

    const result = await local.markSeasonWatched(USER, item.id, 1);
    expect(result).toEqual({ markedCount: 2 });

    const view = await local.getShowEpisodesView(USER, item.id);
    expect(view.seasons.map((s) => s.seasonNumber)).toEqual([1, 0]); // season 0 last
    const season1 = view.seasons[0];
    expect(season1?.isComplete).toBe(true);
    expect(season1?.watchedCount).toBe(2);
  });

  it('selects the next unwatched, available episode in broadcast order (season 0 sorts first, per the server policy)', async () => {
    const item = local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    // Season 0's special (null air date = available) sorts first in broadcast
    // order, exactly like the server's next-episode-policy — mark it and S1E1
    // watched so the next unwatched-available episode is S1E2.
    local.markEpisodeWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 0, episodeNumber: 1 }));
    local.markEpisodeWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 }));

    const next = await local.getNextEpisode(USER, item.id);
    expect(next.episode).toMatchObject({ seasonNumber: 1, episodeNumber: 2 });
  });

  it('aggregates stats across watched episodes and completed movies', async () => {
    local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    local.markEpisodeWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 }));
    local.markEpisodeWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 2 }));
    local.addTrackedItem(USER, { tmdbId: 603, mediaType: 'movie', status: TrackStatus.COMPLETED });

    const stats = await local.getStats(USER);
    expect(stats).toEqual({
      watchedEpisodeCount: 2,
      watchedShowCount: 1,
      watchedMovieCount: 1,
      episodesRuntimeMinutes: 84,
      moviesRuntimeMinutes: 120,
      totalRuntimeMinutes: 204,
    });
  });

  it('lists a paginated, filtered library with derived effective status', async () => {
    const item = local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    local.markEpisodeWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 }));

    const library = await local.getLibrary(USER, {});
    expect(library.totalItems).toBe(1);
    expect(library.items[0]).toMatchObject({
      trackedItemId: item.id,
      mediaType: 'show',
      effectiveStatus: TrackStatus.WATCHING,
      rating: null,
    });

    // Filter by an effective status that does not match → empty.
    const planned = await local.getLibrary(USER, { status: TrackStatus.PLANNED });
    expect(planned.totalItems).toBe(0);
  });

  it('returns only future-or-today episodes in the upcoming calendar', async () => {
    // A show whose episodes are all in the past yields no upcoming entries.
    local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    const upcoming = await local.getUpcoming(USER);
    expect(upcoming.episodes).toEqual([]);
  });

  it('excludes DROPPED shows from upcoming', async () => {
    catalogApiMocks.getShow.mockImplementation((tmdbId) =>
      Promise.resolve({
        show: { tmdbId, tvdbId: null, imdbId: null, title: `Show ${tmdbId}`, originalTitle: null, overview: null, posterPath: null, firstAirDate: null },
        seasons: [
          {
            season: { tmdbId: null, seasonNumber: 1, title: null, overview: null, posterPath: null, airDate: null },
            episodes: [{ tmdbId: null, episodeNumber: 1, title: 'Future', overview: null, airDate: '2999-01-01', runtimeMinutes: 42 }],
          },
        ],
      }),
    );
    const item = local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    expect((await local.getUpcoming(USER)).episodes).toHaveLength(1);

    local.updateTrackedItemStatus(USER, item.id, TrackStatus.DROPPED);
    expect((await local.getUpcoming(USER)).episodes).toHaveLength(0);
  });
});

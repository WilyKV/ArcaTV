/**
 * Local tracking read/write models — end-to-end over the real local store, with
 * the catalog API mocked. Verifies the client reproduces the server's read
 * shapes (progress, episodes view, stats, upcoming) from on-device marks.
 */
import {
  TrackStatus,
  type CatalogSummaryResponse,
  type MovieAggregate,
  type MovieSummary,
  type ShowAggregate,
  type ShowSummary,
} from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const catalogApiMocks = vi.hoisted(() => ({
  getShow: vi.fn<(tmdbId: number) => Promise<ShowAggregate>>(),
  getMovie: vi.fn<(tmdbId: number) => Promise<MovieAggregate>>(),
  getCatalogSummary:
    vi.fn<(showTmdbIds: readonly number[], movieTmdbIds: readonly number[]) => Promise<CatalogSummaryResponse>>(),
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

/** Lean show summary aligned with the show() aggregate fixture above. */
function showSummary(tmdbId: number, title: string): ShowSummary {
  const aggregate = show(tmdbId, title);
  return {
    tmdbId,
    title,
    posterPath: aggregate.show.posterPath,
    episodes: aggregate.seasons.flatMap((season) =>
      season.episodes.map((episode) => ({
        seasonNumber: season.season.seasonNumber,
        episodeNumber: episode.episodeNumber,
        title: episode.title,
        airDate: episode.airDate,
        runtimeMinutes: episode.runtimeMinutes,
      })),
    ),
  };
}

function movieSummary(tmdbId: number, title: string, runtime: number | null): MovieSummary {
  return { tmdbId, title, posterPath: null, runtimeMinutes: runtime };
}

/** Default batch summary: build a summary for every requested cached id. */
function summaryFor(showTmdbIds: readonly number[], movieTmdbIds: readonly number[]): CatalogSummaryResponse {
  return {
    shows: showTmdbIds.map((id) => showSummary(id, `Show ${id}`)),
    movies: movieTmdbIds.map((id) => movieSummary(id, `Movie ${id}`, 120)),
  };
}

describe('tracking-local read models', () => {
  beforeEach(() => {
    localStorage.clear();
    catalogApiMocks.getShow.mockImplementation((tmdbId) => Promise.resolve(show(tmdbId, `Show ${tmdbId}`)));
    catalogApiMocks.getMovie.mockImplementation((tmdbId) => Promise.resolve(movie(tmdbId, `Movie ${tmdbId}`, 120)));
    catalogApiMocks.getCatalogSummary.mockImplementation((showIds, movieIds) =>
      Promise.resolve(summaryFor(showIds, movieIds)),
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('can finish a show without watching specials and restore them without losing history', async () => {
    const item = local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    local.setSeasonIgnored(USER, item.id, 0, true);
    expect((await local.getNextEpisode(USER, item.id)).episode?.seasonNumber).toBe(1);
    expect(await local.markShowWatched(USER, item.id)).toEqual({ markedCount: 2 });
    expect(await local.getProgress(USER, item.id)).toMatchObject({
      ignoredSeasons: [0], watchedEpisodes: 2, totalEpisodes: 2, percent: 100,
    });
    expect((await local.getNextEpisode(USER, item.id)).episode).toBeNull();
    expect((await local.getLibrary(USER, {})).items[0]?.effectiveStatus).toBe(TrackStatus.COMPLETED);
    expect((await local.getShowEpisodesView(USER, item.id)).seasons[1]?.watchedCount).toBe(0);
    expect((await local.getStats(USER)).watchedEpisodeCount).toBe(2);

    local.setSeasonIgnored(USER, item.id, 0, false);
    expect(await local.getProgress(USER, item.id)).toMatchObject({ watchedEpisodes: 2, totalEpisodes: 3, percent: 66.67 });
    local.setSeasonIgnored(USER, item.id, 1, true);
    expect(await local.getProgress(USER, item.id)).toMatchObject({ watchedEpisodes: 0, totalEpisodes: 1, percent: 0 });
    expect((await local.getStats(USER)).watchedEpisodeCount).toBe(2);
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
    catalogApiMocks.getCatalogSummary.mockImplementation((showIds) =>
      Promise.resolve({
        shows: showIds.map((tmdbId) => ({
          tmdbId,
          title: `Show ${tmdbId}`,
          posterPath: null,
          episodes: [{ seasonNumber: 1, episodeNumber: 1, title: 'Future', airDate: '2999-01-01', runtimeMinutes: 42 }],
        })),
        movies: [],
      }),
    );
    const item = local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    expect((await local.getUpcoming(USER)).episodes).toHaveLength(1);

    local.setSeasonIgnored(USER, item.id, 1, true);
    expect((await local.getUpcoming(USER)).episodes).toHaveLength(0);
    local.setSeasonIgnored(USER, item.id, 1, false);
    local.updateTrackedItemStatus(USER, item.id, TrackStatus.DROPPED);
    expect((await local.getUpcoming(USER)).episodes).toHaveLength(0);
  });

  it('fetches the whole library in ONE batch request, not one per tracked item (audit infra-cost #1)', async () => {
    local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    local.addTrackedItem(USER, { tmdbId: 1400, mediaType: 'show' });
    local.addTrackedItem(USER, { tmdbId: 603, mediaType: 'movie', status: TrackStatus.COMPLETED });

    const library = await local.getLibrary(USER, {});

    expect(library.totalItems).toBe(3);
    expect(catalogApiMocks.getCatalogSummary).toHaveBeenCalledTimes(1);
    expect(catalogApiMocks.getCatalogSummary).toHaveBeenCalledWith([1399, 1400], [603]);
    // No per-item catalog fetches on the library path.
    expect(catalogApiMocks.getShow).not.toHaveBeenCalled();
    expect(catalogApiMocks.getMovie).not.toHaveBeenCalled();
  });

  it('drops an item whose summary is missing instead of failing the whole library (audit correctness #7)', async () => {
    local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    local.addTrackedItem(USER, { tmdbId: 4242, mediaType: 'show' });
    // The server cache only knows 1399; 4242 is omitted from the response.
    catalogApiMocks.getCatalogSummary.mockResolvedValue({ shows: [showSummary(1399, 'Show 1399')], movies: [] });

    const library = await local.getLibrary(USER, {});

    expect(library.totalItems).toBe(1);
    expect(library.items[0]?.tmdbId).toBe(1399);
  });

  it('getWatchPoints returns each watch with its runtime and date (one batched read)', async () => {
    local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });
    local.markEpisodeWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 }), {
      watchedAt: '2020-01-01T00:00:00.000Z',
    });
    local.markEpisodeWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 0, episodeNumber: 1 }), {
      watchedAt: '2021-06-15T00:00:00.000Z',
    });

    const points = await local.getWatchPoints(USER);

    expect(points).toEqual([
      { watchedAt: '2020-01-01T00:00:00.000Z', minutes: 42 }, // S1E1 runtime
      { watchedAt: '2021-06-15T00:00:00.000Z', minutes: 10 }, // special runtime
    ]);
    expect(catalogApiMocks.getCatalogSummary).toHaveBeenCalledTimes(1);
  });

  it('getWatchPoints returns [] with no watches (no catalog read)', async () => {
    await expect(local.getWatchPoints(USER)).resolves.toEqual([]);
    expect(catalogApiMocks.getCatalogSummary).not.toHaveBeenCalled();
  });

  describe('getTrackedItemByTmdb', () => {
    it('resolves a tracked item in one summary request, without paginating the library (audit infra-cost #2)', async () => {
      const item = local.addTrackedItem(USER, { tmdbId: 1399, mediaType: 'show' });

      const found = await local.getTrackedItemByTmdb(USER, 1399, 'show');

      expect(found?.trackedItemId).toBe(item.id);
      expect(catalogApiMocks.getCatalogSummary).toHaveBeenCalledTimes(1);
      expect(catalogApiMocks.getCatalogSummary).toHaveBeenCalledWith([1399], []);
    });

    it('returns null for an untracked tmdbId without any catalog request', async () => {
      const found = await local.getTrackedItemByTmdb(USER, 1399, 'show');

      expect(found).toBeNull();
      expect(catalogApiMocks.getCatalogSummary).not.toHaveBeenCalled();
    });

    it('does not cross-resolve a movie and a show sharing the same tmdbId (audit correctness #3)', async () => {
      // Same numeric id, different media types — the TMDB id spaces overlap.
      local.addTrackedItem(USER, { tmdbId: 777, mediaType: 'show' });
      const movieItem = local.addTrackedItem(USER, { tmdbId: 777, mediaType: 'movie', status: TrackStatus.COMPLETED });

      const asMovie = await local.getTrackedItemByTmdb(USER, 777, 'movie');
      const asShow = await local.getTrackedItemByTmdb(USER, 777, 'show');

      expect(asMovie?.trackedItemId).toBe(movieItem.id);
      expect(asMovie?.mediaType).toBe('movie');
      expect(asShow?.mediaType).toBe('show');
      expect(asShow?.trackedItemId).not.toBe(movieItem.id);
    });
  });
});

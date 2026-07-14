/**
 * applyImportToLocal — writes a server-resolved import payload into the real
 * on-device stores (catalog enrichment mocked). Verifies each domain lands in
 * its store with the imported values.
 */
import { TrackStatus, type MovieAggregate, type ResolveLocalImportResponse, type ShowAggregate } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const catalogApiMocks = vi.hoisted(() => ({
  getShow: vi.fn<(tmdbId: number) => Promise<ShowAggregate>>(),
  getMovie: vi.fn<(tmdbId: number) => Promise<MovieAggregate>>(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

import { applyImportToLocal } from '../../../src/lib/storage/local/apply-import-to-local.js';
import { findLocalRating } from '../../../src/lib/storage/local/ratings-local-store.js';
import { listLocalFavorites } from '../../../src/lib/storage/local/favorites-local-store.js';
import { getLocalList, listLocalLists } from '../../../src/lib/storage/local/lists-local-store.js';
import { makeLocalEpisodeId } from '../../../src/lib/storage/local/tracking/episode-id.js';
import * as tracking from '../../../src/lib/storage/local/tracking/tracking-local-store.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function show(tmdbId: number): ShowAggregate {
  return {
    show: { tmdbId, tvdbId: null, imdbId: null, title: `Show ${tmdbId}`, originalTitle: null, overview: null, posterPath: '/p.jpg', firstAirDate: null },
    seasons: [],
  };
}
function movie(tmdbId: number): MovieAggregate {
  return {
    movie: { tmdbId, imdbId: null, title: `Movie ${tmdbId}`, originalTitle: null, overview: null, posterPath: null, releaseDate: null, runtimeMinutes: 120 },
  };
}

const payload: ResolveLocalImportResponse = {
  summary: { shows: 1, episodesWatched: 1, movies: 1, favorites: 1, ratings: 1, lists: 1, unresolved: 0 },
  trackedShows: [{ tmdbId: 1399, status: TrackStatus.WATCHING }],
  trackedMovies: [{ tmdbId: 603, status: TrackStatus.COMPLETED }],
  episodeWatches: [{ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1, watchedAt: '2020-01-01T00:00:00.000Z' }],
  favorites: [{ tmdbId: 1399, mediaType: 'show' }],
  ratings: [{ targetType: 'movie', tmdbId: 603, score: 8 }],
  lists: [{ name: 'My List', items: [{ tmdbId: 1399, mediaType: 'show' }] }],
  unresolved: [],
};

describe('applyImportToLocal', () => {
  beforeEach(() => {
    localStorage.clear();
    catalogApiMocks.getShow.mockImplementation((tmdbId) => Promise.resolve(show(tmdbId)));
    catalogApiMocks.getMovie.mockImplementation((tmdbId) => Promise.resolve(movie(tmdbId)));
  });
  afterEach(() => vi.clearAllMocks());

  it('writes tracked items, episode watches, ratings, favorites and lists into local stores', async () => {
    await applyImportToLocal(USER, payload);

    const items = tracking.listItems(USER);
    expect(items.find((i) => i.mediaType === 'show' && i.tmdbId === 1399)?.status).toBe(TrackStatus.WATCHING);
    expect(items.find((i) => i.mediaType === 'movie' && i.tmdbId === 603)?.status).toBe(TrackStatus.COMPLETED);

    expect(tracking.watchedEpisodeIdSet(USER).has(makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 }))).toBe(true);

    expect(findLocalRating(USER, 'movie', 603)?.score).toBe(8);

    const favorites = await listLocalFavorites(USER);
    expect(favorites.items.map((f) => f.tmdbId)).toContain(1399);

    const lists = await listLocalLists(USER);
    expect(lists.items).toHaveLength(1);
    const detail = await getLocalList(USER, lists.items[0]!.id);
    expect(detail.name).toBe('My List');
    expect(detail.items.map((i) => i.tmdbId)).toEqual([1399]);
  });

  it('is re-runnable (idempotent) without duplicating', async () => {
    await applyImportToLocal(USER, payload);
    await applyImportToLocal(USER, payload);

    expect(tracking.listItems(USER)).toHaveLength(2); // one show + one movie, not four
    expect((await listLocalFavorites(USER)).items).toHaveLength(1);
    expect((await listLocalLists(USER)).items).toHaveLength(1);
    const detail = await getLocalList(USER, (await listLocalLists(USER)).items[0]!.id);
    expect(detail.items).toHaveLength(1);
  });
});

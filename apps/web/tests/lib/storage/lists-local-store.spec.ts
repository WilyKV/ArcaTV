/**
 * Local-first lists store: named ordered per-user collections, catalog-enriched
 * items, idempotent add, name-uniqueness (409) and not-found (404) errors
 * mirroring the cloud contract.
 */
import type { MovieAggregate, ShowAggregate } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const catalogApiMocks = vi.hoisted(() => ({
  getShow: vi.fn<(tmdbId: number) => Promise<ShowAggregate>>(),
  getMovie: vi.fn<(tmdbId: number) => Promise<MovieAggregate>>(),
  getCatalogSummary: vi.fn(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

import * as lists from '../../../src/lib/storage/local/lists-local-store.js';
import { makeLocalEpisodeId } from '../../../src/lib/storage/local/tracking/episode-id.js';
import { markWatched } from '../../../src/lib/storage/local/tracking/tracking-local-store.js';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function show(tmdbId: number, title: string): ShowAggregate {
  return {
    show: { tmdbId, tvdbId: null, imdbId: null, title, originalTitle: null, overview: null, posterPath: '/p.jpg', firstAirDate: null },
    seasons: [],
  };
}

describe('lists-local-store', () => {
  beforeEach(() => {
    localStorage.clear();
    catalogApiMocks.getShow.mockImplementation((tmdbId) => Promise.resolve(show(tmdbId, `Show ${tmdbId}`)));
    catalogApiMocks.getCatalogSummary.mockResolvedValue({ shows: [], movies: [] });
  });
  afterEach(() => vi.clearAllMocks());

  it('copies a public snapshot once per account without inheriting a viewing state', async () => {
    const snapshot = {
      name: 'Cinéma', description: null, duration: { knownMinutes: 45, partial: false },
      coverImage: 'data:image/jpeg;base64,/9j/2Q==',
      items: [{ mediaType: 'show' as const, tmdbId: 1399, seasonNumber: 1, title: 'Une série', posterPath: '/season.jpg' }],
    };
    const shareId = 'c0ffee00-1000-4000-8000-000000000001';
    await lists.createLocalList(USER, { name: snapshot.name });
    const copy = lists.copyLocalSharedMarathon(USER, shareId, snapshot);
    expect(lists.copyLocalSharedMarathon(USER, shareId, snapshot)).toEqual(copy);
    const list = await lists.getLocalList(USER, copy.listId);
    expect(list.name).toBe('Cinéma (2)');
    expect(list.coverImage).toBe(snapshot.coverImage);
    expect(list.items).toMatchObject([{ seasonNumber: 1, title: 'Une série', position: 0, posterPath: '/season.jpg' }]);
    expect(list.items[0]?.viewing).toBeUndefined();
    expect((await lists.listLocalLists('other-account')).items).toHaveLength(0);
  });

  it('creates a list and lists it back with itemCount', async () => {
    const created = await lists.createLocalList(USER, { name: 'Watchlist' });
    expect(created).toMatchObject({ name: 'Watchlist', description: null, itemCount: 0 });

    const all = await lists.listLocalLists(USER);
    expect(all.items).toHaveLength(1);
    expect(all.items[0]?.name).toBe('Watchlist');
  });

  it('rejects a case-insensitively duplicate name with 409 DUPLICATE_LIST_NAME', async () => {
    await lists.createLocalList(USER, { name: 'Watchlist' });
    await expect(lists.createLocalList(USER, { name: 'watchlist' })).rejects.toMatchObject({
      status: 409,
      code: 'DUPLICATE_LIST_NAME',
    });
  });

  it('rejects unknown list with 404 LIST_NOT_FOUND', async () => {
    await expect(lists.getLocalList(USER, 'nope')).rejects.toMatchObject({ status: 404, code: 'LIST_NOT_FOUND' });
  });

  it('adds catalog-enriched items with ascending positions and is idempotent', async () => {
    const list = await lists.createLocalList(USER, { name: 'L' });
    const a = await lists.addLocalListItem(USER, list.id, { tmdbId: 1, mediaType: 'show' });
    const b = await lists.addLocalListItem(USER, list.id, { tmdbId: 2, mediaType: 'show' });
    expect(a).toMatchObject({ tmdbId: 1, title: 'Show 1', posterPath: '/p.jpg', position: 0 });
    expect(b.position).toBe(1);

    const again = await lists.addLocalListItem(USER, list.id, { tmdbId: 1, mediaType: 'show' });
    expect(again).toEqual(a); // idempotent, original position
    const detail = await lists.getLocalList(USER, list.id);
    expect(detail.items).toHaveLength(2);
  });

  it('reorders items as a full replacement', async () => {
    const list = await lists.createLocalList(USER, { name: 'L' });
    const a = await lists.addLocalListItem(USER, list.id, { tmdbId: 1, mediaType: 'show' });
    const b = await lists.addLocalListItem(USER, list.id, { tmdbId: 2, mediaType: 'show' });

    const detail = await lists.reorderLocalListItems(USER, list.id, [b.id, a.id]);
    expect(detail.items.map((i) => i.tmdbId)).toEqual([2, 1]);
    expect(detail.items.map((i) => i.position)).toEqual([0, 1]);
  });

  it('distinguishes specials from the full show and uses local watches for each entry', async () => {
    const showAggregate = show(1399, 'Une série');
    showAggregate.seasons = [0, 1].map((seasonNumber) => ({
      season: { tmdbId: null, seasonNumber, title: null, overview: null, posterPath: null, airDate: null },
      episodes: [{ tmdbId: null, episodeNumber: 1, title: null, overview: null, airDate: null, runtimeMinutes: 45 }],
    }));
    catalogApiMocks.getShow.mockResolvedValue(showAggregate);
    catalogApiMocks.getCatalogSummary.mockResolvedValue({
      shows: [{ ...showAggregate.show, episodes: showAggregate.seasons.map(({ season, episodes }) => ({
        ...episodes[0], seasonNumber: season.seasonNumber,
      })) }], movies: [],
    });
    const list = await lists.createLocalList(USER, { name: 'Saisons' });
    const specials = await lists.addLocalListItem(USER, list.id, { tmdbId: 1399, mediaType: 'show', seasonNumber: 0 });
    await lists.addLocalListItem(USER, list.id, { tmdbId: 1399, mediaType: 'show' });
    expect(await lists.addLocalListItem(USER, list.id, { tmdbId: 1399, mediaType: 'show', seasonNumber: 0 })).toEqual(specials);
    markWatched(USER, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 0, episodeNumber: 1 }), new Date().toISOString());
    const { items } = await lists.getLocalList(USER, list.id);
    expect(items.map((item) => item.seasonNumber)).toEqual([0, undefined]);
    expect(items[0]?.viewing).toMatchObject({ status: 'COMPLETED', knownMinutes: 45, watchedUnits: 1, totalUnits: 1 });
    expect(items[1]?.viewing).toMatchObject({ status: 'WATCHING', knownMinutes: 90, watchedUnits: 1, totalUnits: 2 });
    const next = await lists.createLocalList(USER, { name: 'Saison suivante' });
    await lists.addLocalListItem(USER, next.id, { tmdbId: 1399, mediaType: 'show', seasonNumber: 1 });
    catalogApiMocks.getCatalogSummary.mockClear();
    const summary = await lists.listLocalLists(USER, true);
    expect(summary.items.map((row) => row.progress)).toEqual([
      { watchedUnits: 2, totalUnits: 3, partial: false },
      { watchedUnits: 0, totalUnits: 1, partial: false },
    ]);
    expect(catalogApiMocks.getCatalogSummary).toHaveBeenCalledExactlyOnceWith([1399], []);
  });

  it('removes an item (404 on unknown item) and renames/deletes a list', async () => {
    const list = await lists.createLocalList(USER, { name: 'L' });
    const item = await lists.addLocalListItem(USER, list.id, { tmdbId: 1, mediaType: 'show' });

    await expect(lists.removeLocalListItem(USER, list.id, 'ghost')).rejects.toMatchObject({ status: 404, code: 'LIST_ITEM_NOT_FOUND' });
    await lists.removeLocalListItem(USER, list.id, item.id);
    expect((await lists.getLocalList(USER, list.id)).items).toHaveLength(0);

    const renamed = await lists.renameLocalList(USER, list.id, { name: 'L2', description: 'desc' });
    expect(renamed).toMatchObject({ name: 'L2', description: 'desc' });

    await lists.deleteLocalList(USER, list.id);
    expect((await lists.listLocalLists(USER)).items).toHaveLength(0);
  });
});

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
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

import * as lists from '../../../src/lib/storage/local/lists-local-store.js';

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
  });
  afterEach(() => vi.clearAllMocks());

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

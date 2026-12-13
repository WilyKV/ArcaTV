/**
 * Ratings + lists storage facades — Strategy dispatch between cloud and local.
 * Both underlying implementations are mocked; asserts routing + argument
 * forwarding (userId injected on the local path).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ratingsCloud = vi.hoisted(() => ({ getRatingByTarget: vi.fn(), upsertRating: vi.fn(), deleteRating: vi.fn() }));
const ratingsLocal = vi.hoisted(() => ({
  getLocalRatingByTarget: vi.fn(),
  upsertLocalRating: vi.fn(),
  deleteLocalRating: vi.fn(),
}));
const listsCloud = vi.hoisted(() => ({ listLists: vi.fn(), createList: vi.fn(), addListItem: vi.fn() }));
const listsLocal = vi.hoisted(() => ({
  listLocalLists: vi.fn(),
  createLocalList: vi.fn(),
  addLocalListItem: vi.fn(),
  getLocalList: vi.fn(),
  renameLocalList: vi.fn(),
  deleteLocalList: vi.fn(),
  removeLocalListItem: vi.fn(),
  reorderLocalListItems: vi.fn(),
}));

vi.mock('../../../src/lib/api/endpoints/ratings.api.js', () => ratingsCloud);
vi.mock('../../../src/lib/storage/local/ratings-local-store.js', () => ratingsLocal);
vi.mock('../../../src/lib/api/endpoints/lists.api.js', () => listsCloud);
vi.mock('../../../src/lib/storage/local/lists-local-store.js', () => listsLocal);

import * as ratings from '../../../src/lib/api/endpoints/ratings.storage.js';
import * as lists from '../../../src/lib/api/endpoints/lists.storage.js';
import { storageModeStore } from '../../../src/lib/storage/storage-mode.js';

describe('ratings/lists facades', () => {
  beforeEach(() => storageModeStore.clear());
  afterEach(() => {
    vi.clearAllMocks();
    storageModeStore.clear();
  });

  it('ratings: cloud mode routes to the cloud client', async () => {
    storageModeStore.set('cloud', 'u1');
    ratingsCloud.upsertRating.mockResolvedValue({});
    await ratings.upsertRating({ targetType: 'show', tmdbId: 1399, score: 8 });
    expect(ratingsCloud.upsertRating).toHaveBeenCalledWith({ targetType: 'show', tmdbId: 1399, score: 8 });
    expect(ratingsLocal.upsertLocalRating).not.toHaveBeenCalled();
  });

  it('ratings: local mode routes to the local store with userId', async () => {
    storageModeStore.set('local', 'user-7');
    ratingsLocal.getLocalRatingByTarget.mockResolvedValue({});
    await ratings.getRatingByTarget({ targetType: 'movie', tmdbId: 603 });
    expect(ratingsLocal.getLocalRatingByTarget).toHaveBeenCalledWith('user-7', { targetType: 'movie', tmdbId: 603 });
    expect(ratingsCloud.getRatingByTarget).not.toHaveBeenCalled();
  });

  it('lists: cloud mode routes to the cloud client', async () => {
    storageModeStore.set('cloud', 'u1');
    listsCloud.createList.mockResolvedValue({});
    await lists.createList({ name: 'L' });
    expect(listsCloud.createList).toHaveBeenCalledWith({ name: 'L' });
    expect(listsLocal.createLocalList).not.toHaveBeenCalled();
  });

  it('lists: local mode routes to the local store with userId', async () => {
    storageModeStore.set('local', 'user-9');
    listsLocal.addLocalListItem.mockResolvedValue({});
    await lists.addListItem('list-1', { tmdbId: 1399, mediaType: 'show' });
    expect(listsLocal.addLocalListItem).toHaveBeenCalledWith('user-9', 'list-1', { tmdbId: 1399, mediaType: 'show' });
    expect(listsCloud.addListItem).not.toHaveBeenCalled();
  });
});

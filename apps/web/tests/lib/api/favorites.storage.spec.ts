/**
 * Favorites storage facade — Strategy dispatch between cloud and local.
 *
 * Both the cloud client (favorites.api) and the local store
 * (favorites-local-store) are mocked; this spec only asserts that the facade
 * routes to the right one based on storageModeStore, and forwards
 * arguments/results unchanged.
 */
import type { AddFavorite, FavoriteResponse, ListFavoritesResponse } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cloudMocks = vi.hoisted(() => ({
  listFavorites: vi.fn<() => Promise<ListFavoritesResponse>>(),
  addFavorite: vi.fn<(input: AddFavorite) => Promise<FavoriteResponse>>(),
  removeFavorite: vi.fn<(id: string) => Promise<void>>(),
}));

const localMocks = vi.hoisted(() => ({
  listLocalFavorites: vi.fn<(userId: string) => Promise<ListFavoritesResponse>>(),
  addLocalFavorite: vi.fn<(userId: string, input: AddFavorite) => Promise<FavoriteResponse>>(),
  removeLocalFavorite: vi.fn<(userId: string, id: string) => Promise<void>>(),
}));

vi.mock('../../../src/lib/api/endpoints/favorites.api.js', () => cloudMocks);
vi.mock('../../../src/lib/storage/local/favorites-local-store.js', () => localMocks);

import { addFavorite, listFavorites, removeFavorite } from '../../../src/lib/api/endpoints/favorites.storage.js';
import { storageModeStore } from '../../../src/lib/storage/storage-mode.js';

const favorite: FavoriteResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Game of Thrones',
  posterPath: '/got.jpg',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const addInput: AddFavorite = { tmdbId: 1399, mediaType: 'show' };

describe('favorites.storage facade', () => {
  beforeEach(() => {
    storageModeStore.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    storageModeStore.clear();
  });

  describe('cloud mode', () => {
    beforeEach(() => {
      storageModeStore.set('cloud', '11111111-1111-4111-8111-111111111111');
    });

    it('list delegates to the cloud client and never the local store', async () => {
      cloudMocks.listFavorites.mockResolvedValue({ items: [favorite] });

      await expect(listFavorites()).resolves.toEqual({ items: [favorite] });
      expect(cloudMocks.listFavorites).toHaveBeenCalledTimes(1);
      expect(localMocks.listLocalFavorites).not.toHaveBeenCalled();
    });

    it('add delegates to the cloud client with the raw input', async () => {
      cloudMocks.addFavorite.mockResolvedValue(favorite);

      await expect(addFavorite(addInput)).resolves.toEqual(favorite);
      expect(cloudMocks.addFavorite).toHaveBeenCalledWith(addInput);
      expect(localMocks.addLocalFavorite).not.toHaveBeenCalled();
    });

    it('remove delegates to the cloud client', async () => {
      cloudMocks.removeFavorite.mockResolvedValue(undefined);

      await removeFavorite(favorite.id);
      expect(cloudMocks.removeFavorite).toHaveBeenCalledWith(favorite.id);
      expect(localMocks.removeLocalFavorite).not.toHaveBeenCalled();
    });
  });

  describe('local mode', () => {
    const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    beforeEach(() => {
      storageModeStore.set('local', USER);
    });

    it('list delegates to the local store scoped to the current userId', async () => {
      localMocks.listLocalFavorites.mockResolvedValue({ items: [favorite] });

      await expect(listFavorites()).resolves.toEqual({ items: [favorite] });
      expect(localMocks.listLocalFavorites).toHaveBeenCalledWith(USER);
      expect(cloudMocks.listFavorites).not.toHaveBeenCalled();
    });

    it('add delegates to the local store with userId and input', async () => {
      localMocks.addLocalFavorite.mockResolvedValue(favorite);

      await expect(addFavorite(addInput)).resolves.toEqual(favorite);
      expect(localMocks.addLocalFavorite).toHaveBeenCalledWith(USER, addInput);
      expect(cloudMocks.addFavorite).not.toHaveBeenCalled();
    });

    it('remove delegates to the local store with userId and id', async () => {
      localMocks.removeLocalFavorite.mockResolvedValue(undefined);

      await removeFavorite(favorite.id);
      expect(localMocks.removeLocalFavorite).toHaveBeenCalledWith(USER, favorite.id);
      expect(cloudMocks.removeFavorite).not.toHaveBeenCalled();
    });
  });

  it('falls back to the anonymous namespace when local mode has no userId yet', async () => {
    storageModeStore.set('local', null);
    localMocks.listLocalFavorites.mockResolvedValue({ items: [] });

    await listFavorites();
    expect(localMocks.listLocalFavorites).toHaveBeenCalledWith('anonymous');
  });
});

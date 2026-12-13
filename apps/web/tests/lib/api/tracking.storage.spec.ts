/**
 * Tracking storage facade — Strategy dispatch between cloud and local.
 * Both implementations are mocked; this asserts routing + argument forwarding.
 */
import { TrackStatus, type LibraryItem, type LibraryResponse, type StatsResponse } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cloudMocks = vi.hoisted(() => ({
  getLibrary: vi.fn(),
  getStats: vi.fn(),
  markSeasonWatched: vi.fn(),
  getTodayActivity: vi.fn(),
}));
const localMocks = vi.hoisted(() => ({
  getLibrary: vi.fn(),
  getStats: vi.fn(),
  markSeasonWatched: vi.fn(),
  getTrackedItemByTmdb: vi.fn(),
  getWatchPoints: vi.fn(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => cloudMocks);
vi.mock('../../../src/lib/storage/local/tracking/tracking-local.js', () => localMocks);

import {
  getLibrary,
  getStats,
  getTodayActivity,
  getTrackedItemByTmdb,
  markSeasonWatched,
} from '../../../src/lib/api/endpoints/tracking.storage.js';
import { storageModeStore } from '../../../src/lib/storage/storage-mode.js';

const emptyLibrary: LibraryResponse = { page: 1, pageSize: 20, totalItems: 0, totalPages: 0, items: [] };

function libraryItem(overrides: Partial<LibraryItem>): LibraryItem {
  return {
    trackedItemId: 't-1',
    mediaType: 'show',
    tmdbId: 1399,
    title: 'Game of Thrones',
    posterPath: null,
    status: TrackStatus.WATCHING,
    effectiveStatus: TrackStatus.WATCHING,
    rating: null,
    progress: { mediaType: 'show', watchedEpisodes: 0, totalEpisodes: 10, percent: 0 },
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function libraryPage(items: LibraryItem[], totalPages = 1): LibraryResponse {
  return { page: 1, pageSize: 100, totalItems: items.length, totalPages, items };
}
const zeroStats: StatsResponse = {
  watchedEpisodeCount: 0,
  watchedShowCount: 0,
  watchedMovieCount: 0,
  episodesRuntimeMinutes: 0,
  moviesRuntimeMinutes: 0,
  totalRuntimeMinutes: 0,
};

describe('tracking.storage facade', () => {
  beforeEach(() => {
    storageModeStore.clear();
  });
  afterEach(() => {
    vi.clearAllMocks();
    storageModeStore.clear();
  });

  it('routes to the cloud client in cloud mode', async () => {
    storageModeStore.set('cloud', 'u1');
    cloudMocks.getLibrary.mockResolvedValue(emptyLibrary);
    cloudMocks.getStats.mockResolvedValue(zeroStats);
    cloudMocks.markSeasonWatched.mockResolvedValue({ markedCount: 3 });

    await getLibrary({ page: 2 });
    await getStats();
    await markSeasonWatched('t1', 1);

    expect(cloudMocks.getLibrary).toHaveBeenCalledWith({ page: 2 });
    expect(cloudMocks.markSeasonWatched).toHaveBeenCalledWith('t1', 1);
    expect(localMocks.getLibrary).not.toHaveBeenCalled();
    expect(localMocks.getStats).not.toHaveBeenCalled();
  });

  it('routes to the local implementation with the current userId in local mode', async () => {
    storageModeStore.set('local', 'user-42');
    localMocks.getLibrary.mockResolvedValue(emptyLibrary);
    localMocks.getStats.mockResolvedValue(zeroStats);
    localMocks.markSeasonWatched.mockResolvedValue({ markedCount: 3 });

    await getLibrary({ page: 2 });
    await getStats();
    await markSeasonWatched('t1', 1);

    expect(localMocks.getLibrary).toHaveBeenCalledWith('user-42', { page: 2 });
    expect(localMocks.getStats).toHaveBeenCalledWith('user-42');
    expect(localMocks.markSeasonWatched).toHaveBeenCalledWith('user-42', 't1', 1);
    expect(cloudMocks.getLibrary).not.toHaveBeenCalled();
  });

  describe('getTrackedItemByTmdb', () => {
    it('delegates to the local O(1) lookup with the current userId in local mode', async () => {
      storageModeStore.set('local', 'user-42');
      const item = libraryItem({ tmdbId: 1399 });
      localMocks.getTrackedItemByTmdb.mockResolvedValue(item);

      const result = await getTrackedItemByTmdb(1399, 'show');

      expect(result).toEqual(item);
      expect(localMocks.getTrackedItemByTmdb).toHaveBeenCalledWith('user-42', 1399, 'show');
      expect(cloudMocks.getLibrary).not.toHaveBeenCalled();
    });

    it('in cloud mode pages the library filtered by mediaType and matches on tmdbId AND mediaType', async () => {
      storageModeStore.set('cloud', 'u1');
      const target = libraryItem({ tmdbId: 1399, mediaType: 'show', trackedItemId: 'show-1399' });
      cloudMocks.getLibrary.mockResolvedValue(libraryPage([target]));

      const result = await getTrackedItemByTmdb(1399, 'show');

      expect(result).toEqual(target);
      expect(cloudMocks.getLibrary).toHaveBeenCalledWith({ page: 1, pageSize: 100, mediaType: 'show' });
      expect(localMocks.getTrackedItemByTmdb).not.toHaveBeenCalled();
    });

    it('in cloud mode paginates to a later page when the item is not on page 1', async () => {
      storageModeStore.set('cloud', 'u1');
      const target = libraryItem({ tmdbId: 1399, trackedItemId: 'show-1399' });
      cloudMocks.getLibrary
        .mockResolvedValueOnce(libraryPage([libraryItem({ tmdbId: 42, trackedItemId: 'x' })], 2))
        .mockResolvedValueOnce(libraryPage([target], 2));

      const result = await getTrackedItemByTmdb(1399, 'show');

      expect(result).toEqual(target);
      expect(cloudMocks.getLibrary).toHaveBeenCalledWith({ page: 2, pageSize: 100, mediaType: 'show' });
    });

    it('in cloud mode returns null when the item is on no page', async () => {
      storageModeStore.set('cloud', 'u1');
      cloudMocks.getLibrary.mockResolvedValue(libraryPage([libraryItem({ tmdbId: 42, trackedItemId: 'x' })]));

      await expect(getTrackedItemByTmdb(1399, 'show')).resolves.toBeNull();
    });
  });

  describe('getTodayActivity (daily challenges source)', () => {
    it('in cloud mode calls the today-activity endpoint with the start of the local day', async () => {
      storageModeStore.set('cloud', 'u1');
      cloudMocks.getTodayActivity.mockResolvedValue({ episodesToday: 4, minutesToday: 176 });

      const result = await getTodayActivity();

      expect(result).toEqual({ episodesToday: 4, minutesToday: 176, moviesToday: 0 });
      expect(cloudMocks.getTodayActivity).toHaveBeenCalledTimes(1);
      const since = cloudMocks.getTodayActivity.mock.calls[0]?.[0] as string;
      // Start of the caller's local day → midnight local, valid ISO instant.
      const parsed = new Date(since);
      expect(Number.isNaN(parsed.getTime())).toBe(false);
      expect(parsed.getHours()).toBe(0);
      expect(parsed.getMinutes()).toBe(0);
      expect(localMocks.getWatchPoints).not.toHaveBeenCalled();
    });

    it('in local mode derives today counts from on-device watch points', async () => {
      storageModeStore.set('local', 'user-42');
      const now = new Date();
      const todayIso = now.toISOString();
      const yesterdayIso = new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString();
      localMocks.getWatchPoints.mockResolvedValue([
        { watchedAt: todayIso, minutes: 42 },
        { watchedAt: todayIso, minutes: 20 },
        { watchedAt: yesterdayIso, minutes: 100 },
      ]);

      const result = await getTodayActivity();

      expect(result).toEqual({ episodesToday: 2, minutesToday: 62, moviesToday: 0 });
      expect(localMocks.getWatchPoints).toHaveBeenCalledWith('user-42');
      expect(cloudMocks.getTodayActivity).not.toHaveBeenCalled();
    });
  });
});

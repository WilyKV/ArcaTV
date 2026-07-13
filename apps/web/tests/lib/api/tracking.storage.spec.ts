/**
 * Tracking storage facade — Strategy dispatch between cloud and local.
 * Both implementations are mocked; this asserts routing + argument forwarding.
 */
import type { LibraryResponse, StatsResponse } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cloudMocks = vi.hoisted(() => ({
  getLibrary: vi.fn(),
  getStats: vi.fn(),
  markSeasonWatched: vi.fn(),
}));
const localMocks = vi.hoisted(() => ({
  getLibrary: vi.fn(),
  getStats: vi.fn(),
  markSeasonWatched: vi.fn(),
}));

vi.mock('../../../src/lib/api/endpoints/tracking.api.js', () => cloudMocks);
vi.mock('../../../src/lib/storage/local/tracking/tracking-local.js', () => localMocks);

import { getLibrary, getStats, markSeasonWatched } from '../../../src/lib/api/endpoints/tracking.storage.js';
import { storageModeStore } from '../../../src/lib/storage/storage-mode.js';

const emptyLibrary: LibraryResponse = { page: 1, pageSize: 20, totalItems: 0, totalPages: 0, items: [] };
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
});

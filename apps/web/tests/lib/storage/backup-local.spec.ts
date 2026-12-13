/**
 * Local backup export/import. Writes through the REAL domain stores so the
 * backup module's (duplicated) storage keys are proven to match — any prefix
 * drift breaks the round-trip.
 */
import { TrackStatus } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BACKUP_FORMAT,
  exportLocalBackup,
  importLocalBackup,
  InvalidBackupError,
} from '../../../src/lib/storage/local/backup-local.js';
import * as tracking from '../../../src/lib/storage/local/tracking/tracking-local.js';
import { makeLocalEpisodeId } from '../../../src/lib/storage/local/tracking/episode-id.js';

/** Seed a favorite via the raw store key (addLocalFavorite would hit the network to resolve a title). */
function seedFavorite(user: string, tmdbId: number): void {
  localStorage.setItem(
    `arcatv:favorites:${user}`,
    JSON.stringify([{ id: `fav-${String(tmdbId)}`, mediaType: 'movie', tmdbId, title: `M${String(tmdbId)}`, posterPath: null, createdAt: 'now' }]),
  );
}

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function seedLibrary(user: string): void {
  tracking.addTrackedItem(user, { tmdbId: 1399, mediaType: 'show' });
  tracking.markEpisodeWatched(user, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 1 }), {
    watchedAt: '2020-01-01T00:00:00.000Z',
  });
  tracking.markEpisodeWatched(user, makeLocalEpisodeId({ showTmdbId: 1399, seasonNumber: 1, episodeNumber: 2 }), {
    watchedAt: '2021-06-15T00:00:00.000Z',
  });
}

describe('local backup', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('exports a versioned envelope capturing the on-device stores', () => {
    seedLibrary(USER);

    const backup = exportLocalBackup(USER, '2026-07-14T00:00:00.000Z');

    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.version).toBe(1);
    expect(backup.exportedAt).toBe('2026-07-14T00:00:00.000Z');
    expect(backup.stores['tracking:items']).toHaveLength(1);
    expect(backup.stores['tracking:watches']).toHaveLength(2);
  });

  it('round-trips into a fresh device, preserving each watch date (lossless)', () => {
    seedLibrary(USER);
    seedFavorite(USER, 603);
    const backup = exportLocalBackup(USER, '2026-07-14T00:00:00.000Z');

    // Fresh "device": same user id, empty storage.
    localStorage.clear();
    const result = importLocalBackup(USER, backup);

    expect(result.added['tracking:items']).toBe(1);
    expect(result.added['tracking:watches']).toBe(2);
    expect(result.added.favorites).toBe(1);

    // The raw watch dates survived the round-trip.
    const restored = exportLocalBackup(USER, 'now');
    const dates = (restored.stores['tracking:watches'] as Array<{ watchedAt: string }>).map((w) => w.watchedAt).sort();
    expect(dates).toEqual(['2020-01-01T00:00:00.000Z', '2021-06-15T00:00:00.000Z']);
  });

  it('is an idempotent union — re-importing adds nothing', () => {
    seedLibrary(USER);
    const backup = exportLocalBackup(USER, 'now');

    const again = importLocalBackup(USER, backup);

    expect(again.total).toBe(0); // everything already present
  });

  it('merges into a non-empty library without clobbering existing entries', () => {
    // Existing device already tracks a different show.
    tracking.addTrackedItem(USER, { tmdbId: 999, mediaType: 'show', status: TrackStatus.WATCHING });
    const backup = { format: BACKUP_FORMAT, version: 1, exportedAt: 'now', stores: {
      'tracking:items': [{ id: 'x', mediaType: 'show', tmdbId: 1399, status: 'PLANNED', createdAt: 'now', updatedAt: 'now' }],
      'tracking:watches': [], ratings: [], lists: [], favorites: [],
    } };

    const result = importLocalBackup(USER, backup);

    expect(result.added['tracking:items']).toBe(1);
    const items = exportLocalBackup(USER, 'now').stores['tracking:items'] as Array<{ tmdbId: number }>;
    expect(items.map((i) => i.tmdbId).sort((a, b) => a - b)).toEqual([999, 1399]);
  });

  it('rejects a file that is not an ArcaTV backup', () => {
    expect(() => importLocalBackup(USER, { hello: 'world' })).toThrow(InvalidBackupError);
    expect(() => importLocalBackup(USER, null)).toThrow(InvalidBackupError);
  });
});

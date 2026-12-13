/**
 * Raw local tracking store: tracked items + episode watches, per-user
 * namespaced localStorage. No catalog data lives here — read models are built
 * in tracking.storage from these marks + catalog aggregates.
 */
import { TrackStatus } from '@arcatv/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import * as store from '../../../src/lib/storage/local/tracking/tracking-local-store.js';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = '2026-07-13T12:00:00.000Z';

describe('tracking-local-store', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('tracked items', () => {
    it('adds an item and finds it by id and by tmdb', () => {
      const item = store.addItem(USER_A, { mediaType: 'show', tmdbId: 1399, status: TrackStatus.PLANNED, now: NOW });
      expect(item).toMatchObject({ mediaType: 'show', tmdbId: 1399, status: TrackStatus.PLANNED });
      expect(store.findItemById(USER_A, item.id)).toEqual(item);
      expect(store.findItemByTmdb(USER_A, 'show', 1399)).toEqual(item);
    });

    it('is idempotent per (mediaType, tmdbId)', () => {
      const first = store.addItem(USER_A, { mediaType: 'show', tmdbId: 1399, status: TrackStatus.PLANNED, now: NOW });
      const second = store.addItem(USER_A, { mediaType: 'show', tmdbId: 1399, status: TrackStatus.WATCHING, now: NOW });
      expect(second).toEqual(first);
      expect(store.listItems(USER_A)).toHaveLength(1);
    });

    it('updates status and updatedAt, returns null for unknown id', () => {
      const item = store.addItem(USER_A, { mediaType: 'show', tmdbId: 1399, status: TrackStatus.PLANNED, now: NOW });
      const later = '2026-07-14T00:00:00.000Z';
      const updated = store.updateItemStatus(USER_A, item.id, TrackStatus.DROPPED, later);
      expect(updated).toMatchObject({ status: TrackStatus.DROPPED, updatedAt: later, createdAt: NOW });
      expect(store.updateItemStatus(USER_A, 'nope', TrackStatus.DROPPED, later)).toBeNull();
    });

    it('namespaces items per user', () => {
      store.addItem(USER_A, { mediaType: 'show', tmdbId: 1399, status: TrackStatus.PLANNED, now: NOW });
      expect(store.listItems(USER_B)).toEqual([]);
    });
  });

  describe('episode watches', () => {
    it('marks and unmarks a single episode', () => {
      store.markWatched(USER_A, 'local-ep:1399:1:1', NOW);
      expect(store.watchedEpisodeIdSet(USER_A).has('local-ep:1399:1:1')).toBe(true);
      store.unmarkWatched(USER_A, 'local-ep:1399:1:1');
      expect(store.watchedEpisodeIdSet(USER_A).has('local-ep:1399:1:1')).toBe(false);
    });

    it('upserts watchedAt on re-mark without duplicating', () => {
      store.markWatched(USER_A, 'local-ep:1399:1:1', NOW);
      const later = '2026-07-20T00:00:00.000Z';
      store.markWatched(USER_A, 'local-ep:1399:1:1', later);
      const watches = store.listWatches(USER_A);
      expect(watches).toHaveLength(1);
      expect(watches[0]?.watchedAt).toBe(later);
    });

    it('markManyWatched only adds not-yet-watched ids and returns the newly-marked count', () => {
      store.markWatched(USER_A, 'local-ep:1399:1:1', NOW);
      const marked = store.markManyWatched(USER_A, ['local-ep:1399:1:1', 'local-ep:1399:1:2', 'local-ep:1399:1:3'], NOW);
      expect(marked).toBe(2);
      expect(store.listWatches(USER_A)).toHaveLength(3);
      expect(store.markManyWatched(USER_A, ['local-ep:1399:1:1'], NOW)).toBe(0);
    });

    it('deleteManyWatched removes matching ids and returns the removed count', () => {
      store.markManyWatched(USER_A, ['local-ep:1399:1:1', 'local-ep:1399:1:2'], NOW);
      expect(store.deleteManyWatched(USER_A, ['local-ep:1399:1:1', 'local-ep:1399:9:9'])).toBe(1);
      expect(store.watchedEpisodeIdSet(USER_A).has('local-ep:1399:1:2')).toBe(true);
      expect(store.watchedEpisodeIdSet(USER_A).has('local-ep:1399:1:1')).toBe(false);
    });

    it('namespaces watches per user', () => {
      store.markWatched(USER_A, 'local-ep:1399:1:1', NOW);
      expect(store.watchedEpisodeIdSet(USER_B).size).toBe(0);
    });
  });
});

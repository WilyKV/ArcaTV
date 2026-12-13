import { describe, expect, it } from 'vitest';

import type { LibraryItem } from '@arcatv/shared';

import { poolFromLibrary } from '../../../src/features/blindtest/hooks/use-blindtest-pool.js';

function libraryItem(overrides: Partial<LibraryItem> & Pick<LibraryItem, 'tmdbId' | 'effectiveStatus'>): LibraryItem {
  return {
    trackedItemId: `t-${String(overrides.tmdbId)}`,
    mediaType: 'show',
    title: `Title ${String(overrides.tmdbId)}`,
    posterPath: '/p.jpg',
    status: overrides.effectiveStatus,
    progress: { mediaType: 'show', watchedEpisodes: 1, totalEpisodes: 1, percent: 100 },
    rating: null,
    updatedAt: '2026-07-17T00:00:00.000Z',
    ...overrides,
  };
}

const ITEMS: LibraryItem[] = [
  libraryItem({ tmdbId: 1, effectiveStatus: 'COMPLETED' }),
  libraryItem({ tmdbId: 2, effectiveStatus: 'WATCHING' }),
  libraryItem({ tmdbId: 3, effectiveStatus: 'PAUSED' }),
  libraryItem({ tmdbId: 4, effectiveStatus: 'PLANNED' }),
  libraryItem({ tmdbId: 5, effectiveStatus: 'DROPPED' }),
];

describe('poolFromLibrary', () => {
  it('completed source keeps only COMPLETED items', () => {
    expect(poolFromLibrary(ITEMS, 'completed').map((i) => i.tmdbId)).toEqual([1]);
  });

  it('watched source keeps completed, watching and paused', () => {
    expect(poolFromLibrary(ITEMS, 'watched').map((i) => i.tmdbId).sort()).toEqual([1, 2, 3]);
  });

  it('all source keeps everything tracked', () => {
    expect(poolFromLibrary(ITEMS, 'all')).toHaveLength(5);
  });

  it('projects library fields onto pool items (year left null)', () => {
    const [item] = poolFromLibrary([libraryItem({ tmdbId: 7, effectiveStatus: 'COMPLETED', title: 'Fringe', posterPath: '/f.jpg', rating: 9 })], 'completed');
    expect(item).toEqual({ mediaType: 'show', tmdbId: 7, title: 'Fringe', posterPath: '/f.jpg', year: null, rating: 9 });
  });
});

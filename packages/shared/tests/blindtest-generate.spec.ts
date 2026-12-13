import { describe, expect, it } from 'vitest';

import type { BlindTestConfig, BlindTestPoolItem } from '../src/blindtest/contract.js';
import { availablePool, eligiblePool, generatePlaylist } from '../src/blindtest/generate.js';

function show(n: number, rating: number | null = null): BlindTestPoolItem {
  return { mediaType: 'show', tmdbId: n, title: `Show ${n}`, posterPath: `/s${n}.jpg`, year: 2000 + n, rating };
}
function movie(n: number, rating: number | null = null): BlindTestPoolItem {
  return { mediaType: 'movie', tmdbId: 1000 + n, title: `Movie ${n}`, posterPath: `/m${n}.jpg`, year: 1990 + n, rating };
}

const POOL: BlindTestPoolItem[] = [
  ...Array.from({ length: 10 }, (_u, i) => show(i + 1, i < 5 ? 9 : 5)),
  ...Array.from({ length: 8 }, (_u, i) => movie(i + 1, i < 4 ? 8 : 4)),
];

function config(overrides: Partial<BlindTestConfig> = {}): BlindTestConfig {
  return {
    mediaFilter: 'both',
    showCount: 3,
    movieCount: 2,
    visualModes: ['poster'],
    answerMode: 'mcq',
    difficulty: 'normal',
    timerSeconds: 30,
    ratingMin: null,
    seed: 'seed-1',
    ...overrides,
  };
}

describe('eligiblePool', () => {
  it('excludes items without a poster', () => {
    const withoutPoster: BlindTestPoolItem = { ...show(99), posterPath: null };
    expect(eligiblePool([withoutPoster], null)).toHaveLength(0);
  });

  it('applies the minimum-rating filter (null ratings excluded when a min is set)', () => {
    const items = [show(1, 9), show(2, 6), show(3, null)];
    expect(eligiblePool(items, 7).map((i) => i.tmdbId)).toEqual([1]);
  });
});

describe('availablePool', () => {
  it('counts eligible shows and movies per media filter', () => {
    expect(availablePool(POOL, 'both', null)).toEqual({ shows: 10, movies: 8, total: 18 });
    expect(availablePool(POOL, 'show', null)).toEqual({ shows: 10, movies: 0, total: 10 });
    expect(availablePool(POOL, 'movie', null)).toEqual({ shows: 0, movies: 8, total: 8 });
  });

  it('respects the rating filter', () => {
    expect(availablePool(POOL, 'both', 7)).toEqual({ shows: 5, movies: 4, total: 9 });
  });
});

describe('generatePlaylist', () => {
  it('draws the requested number of shows and movies', () => {
    const playlist = generatePlaylist(POOL, config({ showCount: 3, movieCount: 2 }));
    expect(playlist.rounds).toHaveLength(5);
    expect(playlist.rounds.filter((r) => r.mediaType === 'show')).toHaveLength(3);
    expect(playlist.rounds.filter((r) => r.mediaType === 'movie')).toHaveLength(2);
  });

  it('is fully deterministic for a given seed', () => {
    const a = generatePlaylist(POOL, config({ seed: 'abc' }));
    const b = generatePlaylist(POOL, config({ seed: 'abc' }));
    expect(a).toEqual(b);
  });

  it('varies with the seed', () => {
    const a = generatePlaylist(POOL, config({ seed: 'abc' }));
    const b = generatePlaylist(POOL, config({ seed: 'xyz' }));
    const idsA = a.rounds.map((r) => r.tmdbId).join(',');
    const idsB = b.rounds.map((r) => r.tmdbId).join(',');
    expect(idsA).not.toBe(idsB);
  });

  it('never repeats a title within a run', () => {
    const playlist = generatePlaylist(POOL, config({ showCount: 10, movieCount: 8 }));
    const ids = playlist.rounds.map((r) => r.tmdbId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('clamps counts to what the pool offers instead of failing', () => {
    const playlist = generatePlaylist(POOL, config({ showCount: 999, movieCount: 999 }));
    expect(playlist.rounds).toHaveLength(18);
  });

  it('honours the media filter', () => {
    const showsOnly = generatePlaylist(POOL, config({ mediaFilter: 'show', showCount: 4, movieCount: 4 }));
    expect(showsOnly.rounds.every((r) => r.mediaType === 'show')).toBe(true);
    expect(showsOnly.rounds).toHaveLength(4);
  });

  it('builds four distinct QCM choices including the correct answer at its index', () => {
    const playlist = generatePlaylist(POOL, config({ answerMode: 'mcq', showCount: 3, movieCount: 2 }));
    for (const round of playlist.rounds) {
      expect(round.choices).toHaveLength(4);
      expect(new Set(round.choices).size).toBe(4);
      expect(round.correctChoiceIndex).not.toBeNull();
      expect(round.choices[round.correctChoiceIndex as number]).toBe(round.title);
    }
  });

  it('omits choices for non-mcq answer modes', () => {
    for (const answerMode of ['free', 'selfEval'] as const) {
      const playlist = generatePlaylist(POOL, config({ answerMode }));
      for (const round of playlist.rounds) {
        expect(round.choices).toEqual([]);
        expect(round.correctChoiceIndex).toBeNull();
      }
    }
  });

  it('respects the rating filter when drawing', () => {
    const playlist = generatePlaylist(POOL, config({ ratingMin: 7, showCount: 10, movieCount: 10 }));
    // Only 5 shows + 4 movies are rated >= 7.
    expect(playlist.rounds).toHaveLength(9);
  });

  it('assigns only allowed visual modes', () => {
    const playlist = generatePlaylist(POOL, config({ visualModes: ['poster'] }));
    expect(playlist.rounds.every((r) => r.visualMode === 'poster')).toBe(true);
  });
});

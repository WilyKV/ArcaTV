import { describe, expect, it } from 'vitest';

import { computeXp, levelForActivity, levelForXp, xpCostForLevel } from '../src/gamification/xp.js';

const ZERO = { watchedEpisodeCount: 0, watchedMovieCount: 0, episodesRuntimeMinutes: 0, moviesRuntimeMinutes: 0 };

describe('computeXp', () => {
  it('is zero with no activity', () => {
    expect(computeXp(ZERO)).toBe(0);
  });

  it('weights runtime minutes plus flat per-episode/per-movie bonuses', () => {
    // 100 ep-min + 200 movie-min = 300 runtime; +10 episodes*5 +2 movies*10
    expect(
      computeXp({ watchedEpisodeCount: 10, watchedMovieCount: 2, episodesRuntimeMinutes: 100, moviesRuntimeMinutes: 200 }),
    ).toBe(300 + 50 + 20);
  });

  it('never goes negative on bad inputs', () => {
    expect(computeXp({ ...ZERO, episodesRuntimeMinutes: -50 })).toBe(0);
  });
});

describe('levelForXp', () => {
  it('starts at level 1 with 0 XP', () => {
    expect(levelForXp(0)).toMatchObject({ level: 1, xpIntoLevel: 0, xpForNextLevel: 1000 });
  });

  it('reaches level 2 at 1000 XP and level 3 at 3000 XP', () => {
    expect(levelForXp(1000).level).toBe(2);
    expect(levelForXp(2999).level).toBe(2);
    expect(levelForXp(3000).level).toBe(3);
  });

  it('reports in-level progress as a 0-100 percentage', () => {
    // Level 2 spans [1000, 3000), cost 2000. At 2000 XP → halfway.
    const p = levelForXp(2000);
    expect(p.level).toBe(2);
    expect(p.xpIntoLevel).toBe(1000);
    expect(p.xpForNextLevel).toBe(2000);
    expect(p.progressPercent).toBe(50);
  });

  it('is monotonic in level as XP grows', () => {
    let last = 0;
    for (const xp of [0, 500, 1000, 5000, 20000, 100000]) {
      const level = levelForXp(xp).level;
      expect(level).toBeGreaterThanOrEqual(last);
      last = level;
    }
  });
});

describe('xpCostForLevel', () => {
  it('grows linearly (1000, 2000, 3000, …)', () => {
    expect(xpCostForLevel(1)).toBe(1000);
    expect(xpCostForLevel(3)).toBe(3000);
  });
});

describe('levelForActivity', () => {
  it('composes computeXp + levelForXp', () => {
    const inputs = { watchedEpisodeCount: 0, watchedMovieCount: 0, episodesRuntimeMinutes: 1000, moviesRuntimeMinutes: 0 };
    expect(levelForActivity(inputs)).toEqual(levelForXp(computeXp(inputs)));
  });
});

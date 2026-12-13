import { describe, expect, it } from 'vitest';

import { BADGES, earnedBadgeCount, evaluateBadges, type BadgeInputs } from '../src/gamification/badges.js';

const ZERO: BadgeInputs = {
  watchedEpisodeCount: 0,
  watchedMovieCount: 0,
  watchedShowCount: 0,
  episodesRuntimeMinutes: 0,
  moviesRuntimeMinutes: 0,
  ratingsCount: 0,
  commentsCount: 0,
  level: 1,
  referralsGiven: 0,
};

describe('evaluateBadges', () => {
  it('returns one status per catalog badge, in order', () => {
    const statuses = evaluateBadges(ZERO);
    expect(statuses).toHaveLength(BADGES.length);
    expect(statuses.map((s) => s.id)).toEqual(BADGES.map((b) => b.id));
  });

  it('earns nothing with zero activity (except level-1 is below level-5 threshold)', () => {
    expect(earnedBadgeCount(ZERO)).toBe(0);
  });

  it('earns the first-episode badge after one episode', () => {
    const statuses = evaluateBadges({ ...ZERO, watchedEpisodeCount: 1 });
    expect(statuses.find((s) => s.id === 'first-episode')?.earned).toBe(true);
  });

  it('computes hours from combined runtime (60 min = 1h) and earns hours-24 at 24h', () => {
    const status = evaluateBadges({ ...ZERO, episodesRuntimeMinutes: 20 * 60, moviesRuntimeMinutes: 4 * 60 }).find(
      (s) => s.id === 'hours-24',
    );
    expect(status?.current).toBe(24);
    expect(status?.earned).toBe(true);
  });

  it('reports partial progress toward an unearned badge', () => {
    const status = evaluateBadges({ ...ZERO, watchedEpisodeCount: 25 }).find((s) => s.id === 'episodes-50');
    expect(status?.earned).toBe(false);
    expect(status?.progressPercent).toBe(50);
  });

  it('earns level badges from the level input', () => {
    const statuses = evaluateBadges({ ...ZERO, level: 10 });
    expect(statuses.find((s) => s.id === 'level-5')?.earned).toBe(true);
    expect(statuses.find((s) => s.id === 'level-10')?.earned).toBe(true);
    expect(statuses.find((s) => s.id === 'level-25')?.earned).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';

import {
  CHALLENGE_POOL,
  dailyChallenges,
  evaluateDailyChallenges,
  type TodayProgress,
} from '../src/gamification/challenges.js';

const NONE: TodayProgress = { episodesToday: 0, minutesToday: 0, moviesToday: 0 };

describe('dailyChallenges', () => {
  it('is deterministic for a given date', () => {
    expect(dailyChallenges('2026-07-15')).toEqual(dailyChallenges('2026-07-15'));
  });

  it('returns the requested count of distinct challenges', () => {
    const picks = dailyChallenges('2026-07-15', 3);
    expect(picks).toHaveLength(3);
    expect(new Set(picks.map((c) => c.id)).size).toBe(3);
  });

  it('varies across days (different selections over a week)', () => {
    const week = ['2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19'];
    const signatures = new Set(week.map((d) => dailyChallenges(d).map((c) => c.id).join(',')));
    expect(signatures.size).toBeGreaterThan(1);
  });

  it('never returns more than the pool size', () => {
    expect(dailyChallenges('2026-07-15', 999)).toHaveLength(CHALLENGE_POOL.length);
  });
});

describe('evaluateDailyChallenges', () => {
  it('marks a challenge done once today progress meets its target', () => {
    const statuses = evaluateDailyChallenges('2026-07-15', { ...NONE, episodesToday: 10, minutesToday: 600, moviesToday: 3 });
    expect(statuses.every((s) => s.done)).toBe(true);
  });

  it('reports partial progress toward an unmet challenge', () => {
    const statuses = evaluateDailyChallenges('2026-07-15', NONE);
    expect(statuses.every((s) => !s.done)).toBe(true);
    expect(statuses.every((s) => s.progressPercent === 0)).toBe(true);
  });
});

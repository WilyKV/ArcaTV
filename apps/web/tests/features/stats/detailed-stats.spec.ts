import { describe, expect, it } from 'vitest';

import { computeDetailedStats, type WatchPoint } from '../../../src/features/stats/detailed-stats.js';

// A fixed "now": Tuesday 14 July 2026, 12:00 local.
const NOW = new Date(2026, 6, 14, 12, 0, 0);

function point(dateIso: string, minutes: number): WatchPoint {
  return { watchedAt: dateIso, minutes };
}

describe('computeDetailedStats', () => {
  it('returns 12 monthly and 12 weekly buckets even with no data', () => {
    const result = computeDetailedStats([], NOW);
    expect(result.monthly).toHaveLength(12);
    expect(result.weekly).toHaveLength(12);
    expect(result.topMarathons).toEqual([]);
    expect(result.episodesThisWeek).toBe(0);
    expect(result.episodesThisMonth).toBe(0);
    expect(result.monthly.every((b) => b.episodes === 0 && b.minutes === 0)).toBe(true);
  });

  it('aggregates episodes and minutes into the current month bucket', () => {
    const points = [
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-07-01T12:00:00.000Z', 50),
    ];

    const result = computeDetailedStats(points, NOW);

    const july = result.monthly[result.monthly.length - 1];
    expect(july?.key).toBe('2026-07');
    expect(july?.episodes).toBe(4);
    expect(july?.minutes).toBe(170);
    expect(result.episodesThisMonth).toBe(4);
  });

  it('counts this week and fills the last weekly bucket from the current week', () => {
    const points = [
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-07-01T12:00:00.000Z', 50), // earlier week
    ];

    const result = computeDetailedStats(points, NOW);

    expect(result.episodesThisWeek).toBe(3);
    expect(result.weekly[result.weekly.length - 1]?.episodes).toBe(3);
  });

  it('ranks the biggest days as marathons, most episodes first', () => {
    const points = [
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-07-14T12:00:00.000Z', 40),
      point('2026-06-02T12:00:00.000Z', 20),
    ];

    const result = computeDetailedStats(points, NOW);

    expect(result.topMarathons[0]).toEqual({ key: '2026-07-14', episodes: 3, minutes: 120 });
    expect(result.topMarathons[1]).toEqual({ key: '2026-06-02', episodes: 1, minutes: 20 });
  });

  it('ignores unparseable timestamps and clamps negative minutes', () => {
    const result = computeDetailedStats([point('not-a-date', 30), point('2026-07-14T12:00:00.000Z', -5)], NOW);
    expect(result.episodesThisMonth).toBe(1);
    expect(result.monthly[result.monthly.length - 1]?.minutes).toBe(0);
  });
});

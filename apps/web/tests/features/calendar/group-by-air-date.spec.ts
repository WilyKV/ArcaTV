import { describe, expect, it } from 'vitest';

import type { UpcomingEpisode } from '@arcatv/shared';

import { groupByAirDate } from '../../../src/features/calendar/group-by-air-date.js';

let nextId = 0;

function episode(overrides: Partial<UpcomingEpisode>): UpcomingEpisode {
  nextId += 1;
  return {
    showTmdbId: 1,
    showTitle: 'Show',
    posterPath: null,
    episodeId: `episode-${String(nextId)}`,
    seasonNumber: 1,
    episodeNumber: 1,
    title: null,
    airDate: '2026-08-01',
    ...overrides,
  };
}

describe('groupByAirDate', () => {
  it('returns an empty array for no episodes', () => {
    expect(groupByAirDate([])).toEqual([]);
  });

  it('groups consecutive episodes sharing an air date into one group', () => {
    const a = episode({ airDate: '2026-08-01', episodeNumber: 1 });
    const b = episode({ airDate: '2026-08-01', episodeNumber: 2 });

    const groups = groupByAirDate([a, b]);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.airDate).toBe('2026-08-01');
    expect(groups[0]?.episodes).toHaveLength(2);
  });

  it('creates a separate group per distinct air date, preserving order', () => {
    const a = episode({ airDate: '2026-08-01' });
    const b = episode({ airDate: '2026-08-02' });
    const c = episode({ airDate: '2026-08-03' });

    const groups = groupByAirDate([a, b, c]);

    expect(groups.map((g) => g.airDate)).toEqual(['2026-08-01', '2026-08-02', '2026-08-03']);
    expect(groups.every((g) => g.episodes.length === 1)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';

import { buildMonthGrid, toDateStr, weekdayLabels } from '../../../src/features/calendar/build-month-grid.js';

describe('buildMonthGrid', () => {
  // August 2026: 1st is a Saturday.
  const weeks = buildMonthGrid(2026, 7, '2026-08-15');

  it('returns a stable 6-week x 7-day grid', () => {
    expect(weeks).toHaveLength(6);
    for (const week of weeks) expect(week).toHaveLength(7);
  });

  it('is Monday-first: the first cell is the Monday on/before the 1st', () => {
    // 2026-08-01 is a Saturday → the grid starts on Monday 2026-07-27.
    expect(weeks[0]?.[0]?.dateStr).toBe('2026-07-27');
    expect(weeks[0]?.[0]?.inMonth).toBe(false);
  });

  it('flags in-month days and today', () => {
    const allDays = weeks.flat();
    const first = allDays.find((d) => d.dateStr === '2026-08-01');
    expect(first?.inMonth).toBe(true);
    expect(first?.day).toBe(1);
    expect(allDays.find((d) => d.dateStr === '2026-08-15')?.isToday).toBe(true);
    expect(allDays.filter((d) => d.isToday)).toHaveLength(1);
  });

  it('covers every day of the month exactly once', () => {
    const inMonth = weeks.flat().filter((d) => d.inMonth);
    expect(inMonth).toHaveLength(31); // August has 31 days
    expect(new Set(inMonth.map((d) => d.day)).size).toBe(31);
  });
});

describe('toDateStr', () => {
  it('formats a local date as YYYY-MM-DD with zero-padding', () => {
    expect(toDateStr(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('weekdayLabels', () => {
  it('returns 7 Monday-first labels', () => {
    const labels = weekdayLabels('en-US');
    expect(labels).toHaveLength(7);
    expect(labels[0]?.toLowerCase()).toContain('mon');
    expect(labels[6]?.toLowerCase()).toContain('sun');
  });
});

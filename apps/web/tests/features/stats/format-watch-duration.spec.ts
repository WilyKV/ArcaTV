/**
 * RED phase — E6 tranche 2 (page Statistiques).
 *
 * Production code under test does not exist yet:
 *   - src/features/stats/format-watch-duration.ts (formatWatchDuration)
 *
 * Exact conversion rule under test (documented here so the Green-phase
 * implementation and this spec agree byte-for-byte — 30-day months, 24-hour
 * days, all parts are integer floors, never negative/fractional):
 *
 *   hoursTotal = floor(totalMinutes / 60)
 *   daysTotal  = floor(hoursTotal / 24)
 *   months     = floor(daysTotal / 30)
 *   days       = daysTotal % 30
 *   hours      = hoursTotal % 24
 *
 * Pure function, no React/DOM involved — plain Vitest assertions, no RTL.
 */
import { describe, expect, it } from 'vitest';

import { formatWatchDuration } from '../../../src/features/stats/format-watch-duration.js';

describe('formatWatchDuration', () => {
  it('should return all zeros when totalMinutes is 0', () => {
    expect(formatWatchDuration(0)).toEqual({ months: 0, days: 0, hours: 0 });
  });

  it('should return all zeros for 45 minutes (under a full hour)', () => {
    expect(formatWatchDuration(45)).toEqual({ months: 0, days: 0, hours: 0 });
  });

  it('should return all zeros for 59 minutes (still less than one full hour)', () => {
    expect(formatWatchDuration(59)).toEqual({ months: 0, days: 0, hours: 0 });
  });

  it('should decompose exactly 60 minutes (1 full hour) into { hours: 1 }', () => {
    expect(formatWatchDuration(60)).toEqual({ months: 0, days: 0, hours: 1 });
  });

  it('should decompose exactly 1440 minutes (1 day = 24 hours) into { days: 1, hours: 0 }', () => {
    expect(formatWatchDuration(1440)).toEqual({ months: 0, days: 1, hours: 0 });
  });

  it('should decompose exactly 43200 minutes (30 days = 1 month) into { months: 1, days: 0, hours: 0 }', () => {
    expect(formatWatchDuration(43200)).toEqual({ months: 1, days: 0, hours: 0 });
  });

  /**
   * Composite case, chosen to reproduce the TV Time-style example quoted in
   * the brief ("Temps passé devant des séries : 6 mois 22 jours 5 heures").
   * 291180 minutes decomposes into 6 months, 22 days, 5 hours per the exact
   * rule documented above:
   *   hoursTotal = floor(291180 / 60) = 4853
   *   daysTotal  = floor(4853 / 24)   = 202   (24 * 202 = 4848, remainder 5)
   *   months     = floor(202 / 30)   = 6     (30 * 6 = 180, remainder 22)
   *   days       = 202 % 30          = 22
   *   hours      = 4853 % 24         = 5
   */
  it('should decompose 291180 minutes into 6 months, 22 days and 5 hours', () => {
    expect(formatWatchDuration(291180)).toEqual({ months: 6, days: 22, hours: 5 });
  });

  it('should never return a negative or non-integer field for an arbitrary input', () => {
    const result = formatWatchDuration(100);

    expect(Number.isInteger(result.months)).toBe(true);
    expect(Number.isInteger(result.days)).toBe(true);
    expect(Number.isInteger(result.hours)).toBe(true);
    expect(result.months).toBeGreaterThanOrEqual(0);
    expect(result.days).toBeGreaterThanOrEqual(0);
    expect(result.hours).toBeGreaterThanOrEqual(0);
  });
});

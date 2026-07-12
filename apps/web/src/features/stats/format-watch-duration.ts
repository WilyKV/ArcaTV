export interface WatchDuration {
  readonly months: number;
  readonly days: number;
  readonly hours: number;
}

/**
 * Decomposes a total viewing duration (in minutes) into months (30 days),
 * days (24 hours) and hours. All parts are integer floors; the exact
 * conversion rule is documented in
 * tests/features/stats/format-watch-duration.spec.ts.
 */
export function formatWatchDuration(totalMinutes: number): WatchDuration {
  const hoursTotal = Math.floor(totalMinutes / 60);
  const daysTotal = Math.floor(hoursTotal / 24);
  const months = Math.floor(daysTotal / 30);
  const days = daysTotal % 30;
  const hours = hoursTotal % 24;
  return { months, days, hours };
}

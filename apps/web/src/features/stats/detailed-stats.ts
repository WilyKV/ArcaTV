/**
 * Pure, data-only aggregation of a user's episode watches into the time series
 * and rankings the enriched Stats page needs. No i18n here — buckets carry
 * machine keys (YYYY-MM for months, the Monday YYYY-MM-DD for weeks, YYYY-MM-DD
 * for days); the UI formats the labels. Computed on-device from the local watch
 * history, so it works for every free (local-first) user.
 */
export interface WatchPoint {
  /** ISO timestamp the episode was marked watched. */
  readonly watchedAt: string;
  /** Episode runtime in minutes (0 when unknown). */
  readonly minutes: number;
}

export interface StatBucket {
  readonly key: string;
  readonly episodes: number;
  readonly minutes: number;
}

export interface DetailedStats {
  /** Last 12 months, chronological, zero-filled. */
  readonly monthly: StatBucket[];
  /** Last 12 weeks (Monday-keyed), chronological, zero-filled. */
  readonly weekly: StatBucket[];
  /** Up to 5 biggest days ("marathons"), most episodes first. */
  readonly topMarathons: StatBucket[];
  readonly episodesThisWeek: number;
  readonly episodesThisMonth: number;
}

const MONTHS_BACK = 12;
const WEEKS_BACK = 12;
const MAX_MARATHONS = 5;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function monthKey(date: Date): string {
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}`;
}

function dateKey(date: Date): string {
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local Monday (00:00) of the week containing `d`. */
function mondayOf(d: Date): Date {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (date.getDay() + 6) % 7; // 0 = Monday
  date.setDate(date.getDate() - offset);
  return date;
}

interface Tally {
  episodes: number;
  minutes: number;
}

function addTo(map: Map<string, Tally>, key: string, minutes: number): void {
  const current = map.get(key) ?? { episodes: 0, minutes: 0 };
  current.episodes += 1;
  current.minutes += minutes;
  map.set(key, current);
}

function series(keys: string[], map: Map<string, Tally>): StatBucket[] {
  return keys.map((key) => {
    const tally = map.get(key) ?? { episodes: 0, minutes: 0 };
    return { key, episodes: tally.episodes, minutes: tally.minutes };
  });
}

export function computeDetailedStats(points: readonly WatchPoint[], now: Date): DetailedStats {
  const byMonth = new Map<string, Tally>();
  const byWeek = new Map<string, Tally>();
  const byDay = new Map<string, Tally>();

  for (const point of points) {
    const date = new Date(point.watchedAt);
    if (Number.isNaN(date.getTime())) continue;
    const minutes = Number.isFinite(point.minutes) ? Math.max(0, point.minutes) : 0;
    addTo(byMonth, monthKey(date), minutes);
    addTo(byWeek, dateKey(mondayOf(date)), minutes);
    addTo(byDay, dateKey(date), minutes);
  }

  const monthKeys: string[] = [];
  for (let i = MONTHS_BACK - 1; i >= 0; i -= 1) {
    monthKeys.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  }

  const weekMonday = mondayOf(now);
  const weekKeys: string[] = [];
  for (let i = WEEKS_BACK - 1; i >= 0; i -= 1) {
    const d = new Date(weekMonday);
    d.setDate(weekMonday.getDate() - i * 7);
    weekKeys.push(dateKey(d));
  }

  const topMarathons = [...byDay.entries()]
    .map(([key, tally]) => ({ key, episodes: tally.episodes, minutes: tally.minutes }))
    .sort((a, b) => b.episodes - a.episodes || b.minutes - a.minutes || (a.key < b.key ? 1 : -1))
    .slice(0, MAX_MARATHONS);

  return {
    monthly: series(monthKeys, byMonth),
    weekly: series(weekKeys, byWeek),
    topMarathons,
    episodesThisWeek: byWeek.get(dateKey(weekMonday))?.episodes ?? 0,
    episodesThisMonth: byMonth.get(monthKey(now))?.episodes ?? 0,
  };
}

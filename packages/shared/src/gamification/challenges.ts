/**
 * Daily challenges — a small, deterministic rotating set of goals for "today".
 * The selection is a pure function of the calendar day (an `YYYY-MM-DD` key), so
 * every device shows the same challenges on the same day with no server state,
 * and progress is evaluated against whatever "today" activity the caller can
 * measure locally (episodes / minutes / movies watched since midnight).
 *
 * Copy (title/description) lives in the web i18n bundle keyed by challenge id —
 * same convention as badges.ts.
 */

export type ChallengeMetric = 'episodesToday' | 'minutesToday' | 'moviesToday';

export interface ChallengeDefinition {
  readonly id: string;
  readonly metric: ChallengeMetric;
  readonly target: number;
}

/**
 * The pool the daily set is drawn from. Kept intentionally small and
 * achievable; ids are stable (i18n keys). Order is not significant — selection
 * is seeded by the date.
 */
export const CHALLENGE_POOL: readonly ChallengeDefinition[] = [
  { id: 'watch-1-episode', metric: 'episodesToday', target: 1 },
  { id: 'watch-2-episodes', metric: 'episodesToday', target: 2 },
  { id: 'watch-3-episodes', metric: 'episodesToday', target: 3 },
  { id: 'watch-5-episodes', metric: 'episodesToday', target: 5 },
  { id: 'watch-30-minutes', metric: 'minutesToday', target: 30 },
  { id: 'watch-45-minutes', metric: 'minutesToday', target: 45 },
  { id: 'watch-60-minutes', metric: 'minutesToday', target: 60 },
  { id: 'watch-90-minutes', metric: 'minutesToday', target: 90 },
  { id: 'watch-120-minutes', metric: 'minutesToday', target: 120 },
];

export interface TodayProgress {
  readonly episodesToday: number;
  readonly minutesToday: number;
  readonly moviesToday: number;
}

export interface ChallengeStatus {
  readonly id: string;
  readonly metric: ChallengeMetric;
  readonly target: number;
  readonly current: number;
  readonly done: boolean;
  readonly progressPercent: number;
}

/** Small, stable string hash (FNV-1a) → non-negative int, for date-seeded picks. */
function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic Fisher-Yates shuffle seeded by `seed` (LCG). Pure, terminating
 * (fixed number of iterations) — no risk of the cycle/stride infinite loop a
 * modular-stride pick can hit when the stride shares a factor with the length.
 */
function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const shuffled = [...items];
  let state = seed || 1;
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = shuffled[i] as T;
    shuffled[i] = shuffled[j] as T;
    shuffled[j] = tmp;
  }
  return shuffled;
}

/**
 * Deterministically pick `count` distinct challenges for `dateKey`
 * (`YYYY-MM-DD`): a date-seeded shuffle of the pool, sliced to `count`. Same set
 * for everyone on a given day, different day to day, and always terminating.
 */
export function dailyChallenges(dateKey: string, count = 3): ChallengeDefinition[] {
  const take = Math.max(0, Math.min(count, CHALLENGE_POOL.length));
  return seededShuffle(CHALLENGE_POOL, hashString(dateKey)).slice(0, take);
}

function currentFor(progress: TodayProgress, metric: ChallengeMetric): number {
  switch (metric) {
    case 'episodesToday':
      return Math.max(0, progress.episodesToday);
    case 'minutesToday':
      return Math.max(0, progress.minutesToday);
    case 'moviesToday':
      return Math.max(0, progress.moviesToday);
  }
}

/** The day's challenges with progress evaluated against today's activity. */
export function evaluateDailyChallenges(
  dateKey: string,
  progress: TodayProgress,
  count = 3,
): ChallengeStatus[] {
  return dailyChallenges(dateKey, count).map((challenge) => {
    const current = currentFor(progress, challenge.metric);
    const done = current >= challenge.target;
    const progressPercent = done ? 100 : Math.min(100, Math.round((current / challenge.target) * 100));
    return { id: challenge.id, metric: challenge.metric, target: challenge.target, current, done, progressPercent };
  });
}

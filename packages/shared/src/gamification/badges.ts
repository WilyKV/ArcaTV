/**
 * Achievement badges — pure, deterministic evaluation of a user's activity
 * against a fixed catalog of milestones. Like xp.ts, nothing here is persisted:
 * a badge is "earned" iff the underlying metric currently meets its threshold,
 * so badges are always a function of the live stats and can never desync.
 *
 * The catalog carries only stable ids + the metric/threshold maths; the UI maps
 * each id to a localized name/description and an icon (badge copy lives in the
 * web i18n bundle, not here — same convention as every other user-facing
 * string in @arcatv/shared).
 */

export type BadgeMetric =
  | 'episodes'
  | 'movies'
  | 'shows'
  | 'hours'
  | 'ratings'
  | 'comments'
  | 'level'
  | 'referrals';

export interface BadgeDefinition {
  readonly id: string;
  readonly metric: BadgeMetric;
  /** Value of `metric` at or above which the badge is earned. */
  readonly threshold: number;
}

/**
 * The badge catalog. Tiered so there is always a "next" badge to chase across
 * the whole activity range. Ids are stable (used as i18n keys + persisted-free
 * identifiers); never renumber an existing id.
 */
export const BADGES: readonly BadgeDefinition[] = [
  // Episodes watched
  { id: 'first-episode', metric: 'episodes', threshold: 1 },
  { id: 'episodes-50', metric: 'episodes', threshold: 50 },
  { id: 'episodes-250', metric: 'episodes', threshold: 250 },
  { id: 'episodes-1000', metric: 'episodes', threshold: 1000 },
  // Movies watched
  { id: 'first-movie', metric: 'movies', threshold: 1 },
  { id: 'movies-25', metric: 'movies', threshold: 25 },
  { id: 'movies-100', metric: 'movies', threshold: 100 },
  // Shows followed/watched
  { id: 'shows-5', metric: 'shows', threshold: 5 },
  { id: 'shows-25', metric: 'shows', threshold: 25 },
  // Hours invested
  { id: 'hours-24', metric: 'hours', threshold: 24 },
  { id: 'hours-100', metric: 'hours', threshold: 100 },
  { id: 'hours-500', metric: 'hours', threshold: 500 },
  // Ratings given
  { id: 'first-rating', metric: 'ratings', threshold: 1 },
  { id: 'ratings-25', metric: 'ratings', threshold: 25 },
  { id: 'ratings-100', metric: 'ratings', threshold: 100 },
  // Comments written (cloud)
  { id: 'first-comment', metric: 'comments', threshold: 1 },
  { id: 'comments-25', metric: 'comments', threshold: 25 },
  // Levels reached
  { id: 'level-5', metric: 'level', threshold: 5 },
  { id: 'level-10', metric: 'level', threshold: 10 },
  { id: 'level-25', metric: 'level', threshold: 25 },
  // Referrals ("parrainage")
  { id: 'referrals-1', metric: 'referrals', threshold: 1 },
  { id: 'referrals-3', metric: 'referrals', threshold: 3 },
  { id: 'referrals-10', metric: 'referrals', threshold: 10 },
];

export interface BadgeInputs {
  readonly watchedEpisodeCount: number;
  readonly watchedMovieCount: number;
  readonly watchedShowCount: number;
  readonly episodesRuntimeMinutes: number;
  readonly moviesRuntimeMinutes: number;
  readonly ratingsCount: number;
  readonly commentsCount: number;
  readonly level: number;
  readonly referralsGiven: number;
}

export interface BadgeStatus {
  readonly id: string;
  readonly metric: BadgeMetric;
  readonly threshold: number;
  /** Current value of the badge's metric. */
  readonly current: number;
  readonly earned: boolean;
  /** 0-100 progress toward the threshold (100 once earned). */
  readonly progressPercent: number;
}

function metricValue(inputs: BadgeInputs, metric: BadgeMetric): number {
  switch (metric) {
    case 'episodes':
      return Math.max(0, inputs.watchedEpisodeCount);
    case 'movies':
      return Math.max(0, inputs.watchedMovieCount);
    case 'shows':
      return Math.max(0, inputs.watchedShowCount);
    case 'hours':
      return Math.floor((Math.max(0, inputs.episodesRuntimeMinutes) + Math.max(0, inputs.moviesRuntimeMinutes)) / 60);
    case 'ratings':
      return Math.max(0, inputs.ratingsCount);
    case 'comments':
      return Math.max(0, inputs.commentsCount);
    case 'level':
      return Math.max(1, inputs.level);
    case 'referrals':
      return Math.max(0, inputs.referralsGiven);
  }
}

/** Evaluate every badge against the given activity, in catalog order. */
export function evaluateBadges(inputs: BadgeInputs): BadgeStatus[] {
  return BADGES.map((badge) => {
    const current = metricValue(inputs, badge.metric);
    const earned = current >= badge.threshold;
    const progressPercent = earned ? 100 : Math.min(100, Math.round((current / badge.threshold) * 100));
    return { id: badge.id, metric: badge.metric, threshold: badge.threshold, current, earned, progressPercent };
  });
}

/** Count of earned badges — handy for a "12/20" summary. */
export function earnedBadgeCount(inputs: BadgeInputs): number {
  return evaluateBadges(inputs).filter((b) => b.earned).length;
}

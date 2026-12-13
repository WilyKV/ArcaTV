import type { BlindTestHistoryEntry } from './contract.js';

/**
 * Blind-test achievements — a small, self-contained badge set derived purely
 * from the local game history, kept SEPARATE from the core gamification model
 * (xp.ts/badges.ts) because blind-test history is local-only and must not desync
 * the cloud/local-shared level. Like the core badges, nothing is persisted: a
 * badge is earned iff the aggregate history currently meets its threshold.
 */

export type BlindTestBadgeMetric = 'gamesPlayed' | 'bestScore' | 'bestCombo' | 'totalCorrect' | 'perfectRuns';

export interface BlindTestBadgeDefinition {
  readonly id: string;
  readonly metric: BlindTestBadgeMetric;
  readonly threshold: number;
}

/** Stable ids (i18n keys); tiered so there is always a next one to chase. */
export const BLIND_TEST_BADGES: readonly BlindTestBadgeDefinition[] = [
  { id: 'bt-first-game', metric: 'gamesPlayed', threshold: 1 },
  { id: 'bt-games-10', metric: 'gamesPlayed', threshold: 10 },
  { id: 'bt-games-50', metric: 'gamesPlayed', threshold: 50 },
  { id: 'bt-score-500', metric: 'bestScore', threshold: 500 },
  { id: 'bt-score-2000', metric: 'bestScore', threshold: 2000 },
  { id: 'bt-combo-5', metric: 'bestCombo', threshold: 5 },
  { id: 'bt-combo-10', metric: 'bestCombo', threshold: 10 },
  { id: 'bt-correct-100', metric: 'totalCorrect', threshold: 100 },
  { id: 'bt-perfect', metric: 'perfectRuns', threshold: 1 },
];

export interface BlindTestAggregate {
  readonly gamesPlayed: number;
  readonly bestScore: number;
  readonly bestCombo: number;
  readonly totalCorrect: number;
  /** Number of runs finished at 100% accuracy (with at least one round). */
  readonly perfectRuns: number;
}

export const EMPTY_BLIND_TEST_AGGREGATE: BlindTestAggregate = {
  gamesPlayed: 0,
  bestScore: 0,
  bestCombo: 0,
  totalCorrect: 0,
  perfectRuns: 0,
};

/** Folds a history list into the aggregate the badges are evaluated against. */
export function aggregateBlindTestHistory(entries: readonly BlindTestHistoryEntry[]): BlindTestAggregate {
  return entries.reduce<BlindTestAggregate>((acc, entry) => {
    const { summary } = entry;
    const isPerfect = summary.totalRounds > 0 && summary.accuracyPercent === 100;
    return {
      gamesPlayed: acc.gamesPlayed + 1,
      bestScore: Math.max(acc.bestScore, summary.score),
      bestCombo: Math.max(acc.bestCombo, summary.bestCombo),
      totalCorrect: acc.totalCorrect + summary.correctCount,
      perfectRuns: acc.perfectRuns + (isPerfect ? 1 : 0),
    };
  }, EMPTY_BLIND_TEST_AGGREGATE);
}

export interface BlindTestBadgeStatus {
  readonly id: string;
  readonly metric: BlindTestBadgeMetric;
  readonly threshold: number;
  readonly current: number;
  readonly earned: boolean;
  readonly progressPercent: number;
}

function metricValue(aggregate: BlindTestAggregate, metric: BlindTestBadgeMetric): number {
  switch (metric) {
    case 'gamesPlayed':
      return aggregate.gamesPlayed;
    case 'bestScore':
      return aggregate.bestScore;
    case 'bestCombo':
      return aggregate.bestCombo;
    case 'totalCorrect':
      return aggregate.totalCorrect;
    case 'perfectRuns':
      return aggregate.perfectRuns;
  }
}

/** Every blind-test badge with its earned state, in catalog order. */
export function evaluateBlindTestBadges(aggregate: BlindTestAggregate): BlindTestBadgeStatus[] {
  return BLIND_TEST_BADGES.map((badge) => {
    const current = metricValue(aggregate, badge.metric);
    const earned = current >= badge.threshold;
    const progressPercent = earned ? 100 : Math.min(100, Math.round((current / badge.threshold) * 100));
    return { id: badge.id, metric: badge.metric, threshold: badge.threshold, current, earned, progressPercent };
  });
}

/**
 * The badge ids newly earned by going from `before` to `after` — for the
 * results screen to celebrate exactly what THIS game unlocked.
 */
export function newlyEarnedBlindTestBadges(before: BlindTestAggregate, after: BlindTestAggregate): string[] {
  const earnedBefore = new Set(evaluateBlindTestBadges(before).filter((b) => b.earned).map((b) => b.id));
  return evaluateBlindTestBadges(after)
    .filter((b) => b.earned && !earnedBefore.has(b.id))
    .map((b) => b.id);
}

import { describe, expect, it } from 'vitest';

import type { BlindTestHistoryEntry } from '../src/blindtest/contract.js';
import {
  aggregateBlindTestHistory,
  evaluateBlindTestBadges,
  newlyEarnedBlindTestBadges,
  EMPTY_BLIND_TEST_AGGREGATE,
} from '../src/blindtest/achievements.js';

function entry(score: number, combo: number, correct: number, total: number, accuracy: number): BlindTestHistoryEntry {
  return {
    id: `id-${String(score)}-${String(correct)}`,
    playedAt: '2026-07-18T10:00:00.000Z',
    summary: { seed: 's', totalRounds: total, correctCount: correct, accuracyPercent: accuracy, score, bestCombo: combo },
    mediaFilter: 'both',
    answerMode: 'mcq',
    difficulty: 'normal',
  };
}

describe('aggregateBlindTestHistory', () => {
  it('is the empty aggregate for no history', () => {
    expect(aggregateBlindTestHistory([])).toEqual(EMPTY_BLIND_TEST_AGGREGATE);
  });

  it('folds games, best score/combo, total correct and perfect runs', () => {
    const aggregate = aggregateBlindTestHistory([
      entry(600, 4, 8, 10, 80),
      entry(1200, 7, 10, 10, 100),
      entry(300, 2, 5, 12, 42),
    ]);
    expect(aggregate).toEqual({ gamesPlayed: 3, bestScore: 1200, bestCombo: 7, totalCorrect: 23, perfectRuns: 1 });
  });

  it('does not count an empty (0-round) run as perfect', () => {
    expect(aggregateBlindTestHistory([entry(0, 0, 0, 0, 0)]).perfectRuns).toBe(0);
  });
});

describe('evaluateBlindTestBadges', () => {
  it('earns the first-game and score badges once thresholds are met', () => {
    const badges = evaluateBlindTestBadges({ gamesPlayed: 1, bestScore: 600, bestCombo: 3, totalCorrect: 8, perfectRuns: 0 });
    const earned = new Set(badges.filter((b) => b.earned).map((b) => b.id));
    expect(earned.has('bt-first-game')).toBe(true);
    expect(earned.has('bt-score-500')).toBe(true);
    expect(earned.has('bt-score-2000')).toBe(false);
  });
});

describe('newlyEarnedBlindTestBadges', () => {
  it('returns only the badges unlocked by the transition', () => {
    const before = { gamesPlayed: 0, bestScore: 0, bestCombo: 0, totalCorrect: 0, perfectRuns: 0 };
    const after = { gamesPlayed: 1, bestScore: 700, bestCombo: 6, totalCorrect: 9, perfectRuns: 1 };
    const newly = newlyEarnedBlindTestBadges(before, after);
    expect(newly).toContain('bt-first-game');
    expect(newly).toContain('bt-score-500');
    expect(newly).toContain('bt-combo-5');
    expect(newly).toContain('bt-perfect');
    expect(newly).not.toContain('bt-score-2000');
  });
});

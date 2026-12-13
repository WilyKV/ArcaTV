import { describe, expect, it } from 'vitest';

import type { BlindTestRoundResult } from '../src/blindtest/contract.js';
import {
  BASE_ROUND_POINTS,
  MAX_COMBO_MULTIPLIER,
  MIN_CORRECT_POINTS,
  scoreRound,
  summarize,
} from '../src/blindtest/scoring.js';

const TIMER_MS = 30_000;

describe('scoreRound', () => {
  it('awards nothing and resets the combo for a non-correct outcome', () => {
    for (const outcome of ['wrong', 'skipped', 'timeout'] as const) {
      expect(scoreRound({ outcome, msRemaining: 15_000, timerMs: TIMER_MS, comboBefore: 4, scoreMultiplier: 1 })).toEqual({
        points: 0,
        comboAfter: 0,
      });
    }
  });

  it('rewards speed: more time remaining scores higher', () => {
    const fast = scoreRound({ outcome: 'correct', msRemaining: 29_000, timerMs: TIMER_MS, comboBefore: 0, scoreMultiplier: 1 });
    const slow = scoreRound({ outcome: 'correct', msRemaining: 2_000, timerMs: TIMER_MS, comboBefore: 0, scoreMultiplier: 1 });
    expect(fast.points).toBeGreaterThan(slow.points);
    expect(slow.points).toBeGreaterThanOrEqual(MIN_CORRECT_POINTS);
    expect(fast.points).toBeLessThanOrEqual(BASE_ROUND_POINTS * MAX_COMBO_MULTIPLIER);
  });

  it('extends the combo and applies a growing multiplier', () => {
    const first = scoreRound({ outcome: 'correct', msRemaining: 30_000, timerMs: TIMER_MS, comboBefore: 0, scoreMultiplier: 1 });
    const streak = scoreRound({ outcome: 'correct', msRemaining: 30_000, timerMs: TIMER_MS, comboBefore: 5, scoreMultiplier: 1 });
    expect(first.comboAfter).toBe(1);
    expect(streak.comboAfter).toBe(6);
    expect(streak.points).toBeGreaterThan(first.points);
  });

  it('caps the combo multiplier', () => {
    const huge = scoreRound({ outcome: 'correct', msRemaining: 30_000, timerMs: TIMER_MS, comboBefore: 1000, scoreMultiplier: 1 });
    expect(huge.points).toBe(Math.round(BASE_ROUND_POINTS * MAX_COMBO_MULTIPLIER));
  });

  it('scales by the difficulty multiplier', () => {
    const easy = scoreRound({ outcome: 'correct', msRemaining: 30_000, timerMs: TIMER_MS, comboBefore: 0, scoreMultiplier: 1 });
    const hard = scoreRound({ outcome: 'correct', msRemaining: 30_000, timerMs: TIMER_MS, comboBefore: 0, scoreMultiplier: 2 });
    expect(hard.points).toBe(easy.points * 2);
  });

  it('never divides by zero when the timer is zero', () => {
    const result = scoreRound({ outcome: 'correct', msRemaining: 0, timerMs: 0, comboBefore: 0, scoreMultiplier: 1 });
    expect(result.points).toBe(MIN_CORRECT_POINTS);
  });
});

describe('summarize', () => {
  const results: BlindTestRoundResult[] = [
    { roundIndex: 0, outcome: 'correct', msRemaining: 20_000, points: 90, combo: 1 },
    { roundIndex: 1, outcome: 'correct', msRemaining: 10_000, points: 70, combo: 2 },
    { roundIndex: 2, outcome: 'wrong', msRemaining: 0, points: 0, combo: 0 },
    { roundIndex: 3, outcome: 'timeout', msRemaining: 0, points: 0, combo: 0 },
  ];

  it('aggregates score, correct count, best combo and accuracy', () => {
    const summary = summarize('seed-1', results);
    expect(summary.seed).toBe('seed-1');
    expect(summary.totalRounds).toBe(4);
    expect(summary.correctCount).toBe(2);
    expect(summary.score).toBe(160);
    expect(summary.bestCombo).toBe(2);
    expect(summary.accuracyPercent).toBe(50);
  });

  it('reports 0% accuracy for an empty run without dividing by zero', () => {
    const summary = summarize('seed-empty', []);
    expect(summary.accuracyPercent).toBe(0);
    expect(summary.score).toBe(0);
  });
});

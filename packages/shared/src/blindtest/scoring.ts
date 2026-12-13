import type { BlindTestOutcome, BlindTestRoundResult, BlindTestSummary } from './contract.js';

/**
 * Blind-test scoring — pure, so the player, its tests, and any future
 * server-side leaderboard compute identical scores. Rewards speed (answer while
 * more of the timer remains) and consistency (a growing combo multiplier for
 * consecutive correct answers), scaled by the difficulty multiplier.
 */

/** Points a correct answer is worth at full remaining time, before multipliers. */
export const BASE_ROUND_POINTS = 100;
/** Floor a correct-but-last-second answer still earns (before multipliers). */
export const MIN_CORRECT_POINTS = 20;
/** Each consecutive correct answer beyond the first adds this to the multiplier. */
export const COMBO_STEP = 0.1;
/** Cap on the combo multiplier so a long streak can't run away with the score. */
export const MAX_COMBO_MULTIPLIER = 2;

export interface RoundScoreInput {
  readonly outcome: BlindTestOutcome;
  /** Milliseconds left on the timer when the player answered. */
  readonly msRemaining: number;
  /** Total timer length for the round, in milliseconds (> 0). */
  readonly timerMs: number;
  /** Consecutive correct answers BEFORE this round (0 to start / after a miss). */
  readonly comboBefore: number;
  /** Difficulty score multiplier (see DIFFICULTY_PRESETS). */
  readonly scoreMultiplier: number;
}

export interface RoundScore {
  readonly points: number;
  /** Combo length AFTER this round (comboBefore + 1 on correct, else 0). */
  readonly comboAfter: number;
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Scores one round. Only a `correct` outcome earns points and extends the combo;
 * `wrong`/`skipped`/`timeout` score 0 and reset the combo to 0.
 */
export function scoreRound(input: RoundScoreInput): RoundScore {
  if (input.outcome !== 'correct') {
    return { points: 0, comboAfter: 0 };
  }
  const timeFraction = input.timerMs > 0 ? clamp01(input.msRemaining / input.timerMs) : 0;
  const speedPoints = MIN_CORRECT_POINTS + (BASE_ROUND_POINTS - MIN_CORRECT_POINTS) * timeFraction;
  const comboMultiplier = Math.min(MAX_COMBO_MULTIPLIER, 1 + Math.max(0, input.comboBefore) * COMBO_STEP);
  const points = Math.round(speedPoints * comboMultiplier * Math.max(0, input.scoreMultiplier));
  return { points, comboAfter: Math.max(0, input.comboBefore) + 1 };
}

/**
 * Aggregates per-round results into the end-of-game summary. `totalRounds`
 * defaults to the number of results (every round played), but callers may pass
 * the playlist length explicitly if a game was abandoned early.
 */
export function summarize(
  seed: string,
  results: readonly BlindTestRoundResult[],
  totalRounds: number = results.length,
): BlindTestSummary {
  const correctCount = results.filter((r) => r.outcome === 'correct').length;
  const score = results.reduce((sum, r) => sum + Math.max(0, r.points), 0);
  const bestCombo = results.reduce((best, r) => Math.max(best, r.combo), 0);
  const denom = Math.max(0, totalRounds);
  const accuracyPercent = denom === 0 ? 0 : Math.round((correctCount / denom) * 100);
  return { seed, totalRounds: denom, correctCount, accuracyPercent, score, bestCombo };
}

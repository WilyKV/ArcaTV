import type { BlindTestDifficulty } from './contract.js';

/**
 * Static difficulty presets. Shared (not web-only) because both the setup screen
 * (to seed the timer) and the scoring maths (the multiplier) read them, so they
 * must agree. The poster blur radius is expressed in CSS pixels: the reveal
 * animation interpolates from `posterBlurPx` down to 0 as the timer elapses, so
 * a harder preset simply starts blurrier.
 */
export interface DifficultyPreset {
  /** Default per-round countdown. The user can still override it. */
  readonly timerSeconds: number;
  /** Starting blur radius (px) for a poster round; eases to 0 over the timer. */
  readonly posterBlurPx: number;
  /**
   * When true, a synopsis round also redacts secondary proper-noun-ish tokens,
   * not just the exact title — harder to guess. Poster rounds ignore it.
   */
  readonly aggressiveRedaction: boolean;
  /** Reward for playing a harder setting: multiplies the per-round base points. */
  readonly scoreMultiplier: number;
}

export const DIFFICULTY_PRESETS: Record<BlindTestDifficulty, DifficultyPreset> = {
  easy: { timerSeconds: 30, posterBlurPx: 18, aggressiveRedaction: false, scoreMultiplier: 1 },
  normal: { timerSeconds: 30, posterBlurPx: 26, aggressiveRedaction: false, scoreMultiplier: 1.5 },
  hard: { timerSeconds: 20, posterBlurPx: 40, aggressiveRedaction: true, scoreMultiplier: 2 },
};

export function difficultyPreset(difficulty: BlindTestDifficulty): DifficultyPreset {
  return DIFFICULTY_PRESETS[difficulty];
}

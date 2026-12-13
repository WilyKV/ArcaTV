import type { BlindTestConfig } from '@arcatv/shared';
import { DIFFICULTY_PRESETS } from '@arcatv/shared';

import type { BlindTestSource } from './hooks/use-blindtest-pool.js';

/**
 * Setup-screen state: the shared `BlindTestConfig` plus the web-only `source`
 * (which slice of the library to draw from — a UI concern, not part of the
 * deterministic generation contract).
 */
export interface BlindTestSetupState extends BlindTestConfig {
  readonly source: BlindTestSource;
}

/** `YYYY-MM-DD` in local time — the "défi du jour" seed component. */
export function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** A fresh, shareable random seed (web-side only — generation stays pure of it). */
export function randomSeed(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** The deterministic daily-challenge seed: same run for everyone, per day. */
export function dailySeed(date: Date = new Date()): string {
  return `daily-${localDateKey(date)}`;
}

export const DEFAULT_SETUP: BlindTestSetupState = {
  source: 'watched',
  mediaFilter: 'both',
  showCount: 8,
  movieCount: 4,
  visualModes: ['poster'],
  answerMode: 'mcq',
  difficulty: 'normal',
  timerSeconds: DIFFICULTY_PRESETS.normal.timerSeconds,
  ratingMin: null,
  suddenDeath: false,
  seed: randomSeed(),
};

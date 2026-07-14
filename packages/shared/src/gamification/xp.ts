/**
 * Gamification XP — the single source of truth for how experience points and
 * levels are derived from a user's activity. Pure functions (no I/O), so the
 * client computes them on-device from the existing stats read-model and the
 * server can reuse the exact same math later. Nothing here is persisted: XP and
 * level are always a deterministic function of the user's history.
 *
 * Weighting is runtime-first (time actually invested), with small flat bonuses
 * for finishing episodes/movies so early activity still feels rewarding.
 */
export interface XpInputs {
  readonly watchedEpisodeCount: number;
  readonly watchedMovieCount: number;
  readonly episodesRuntimeMinutes: number;
  readonly moviesRuntimeMinutes: number;
}

const XP_PER_RUNTIME_MINUTE = 1;
const XP_PER_EPISODE = 5;
const XP_PER_MOVIE = 10;

/** Total XP for a set of activity counts. Monotonic: more activity → more XP. */
export function computeXp(inputs: XpInputs): number {
  const runtime = Math.max(0, inputs.episodesRuntimeMinutes) + Math.max(0, inputs.moviesRuntimeMinutes);
  const episodes = Math.max(0, inputs.watchedEpisodeCount);
  const movies = Math.max(0, inputs.watchedMovieCount);
  return Math.round(runtime * XP_PER_RUNTIME_MINUTE + episodes * XP_PER_EPISODE + movies * XP_PER_MOVIE);
}

/** XP cost to go FROM `level` to `level + 1` — grows linearly so levels pace out. */
export function xpCostForLevel(level: number): number {
  return 1000 * Math.max(1, level);
}

export interface LevelProgress {
  readonly level: number;
  /** XP accumulated within the current level. */
  readonly xpIntoLevel: number;
  /** XP needed to span the current level (from its start to the next). */
  readonly xpForNextLevel: number;
  /** 0-100, how far through the current level. */
  readonly progressPercent: number;
  /** Total XP (echoed back for convenience). */
  readonly totalXp: number;
}

/**
 * Resolves a total XP amount to a level and in-level progress. Level 1 starts at
 * 0 XP; each subsequent level costs `xpCostForLevel(level)` more (1000, 2000,
 * 3000, …), so the cumulative threshold to REACH level L is 1000·(L-1)·L/2.
 */
export function levelForXp(totalXp: number): LevelProgress {
  const xp = Math.max(0, Math.floor(totalXp));
  let level = 1;
  let levelStart = 0;
  let cost = xpCostForLevel(level);
  while (xp >= levelStart + cost) {
    levelStart += cost;
    level += 1;
    cost = xpCostForLevel(level);
  }
  const xpIntoLevel = xp - levelStart;
  return {
    level,
    xpIntoLevel,
    xpForNextLevel: cost,
    progressPercent: Math.round((xpIntoLevel / cost) * 100),
    totalXp: xp,
  };
}

/** Convenience: activity counts → level progress in one call. */
export function levelForActivity(inputs: XpInputs): LevelProgress {
  return levelForXp(computeXp(inputs));
}

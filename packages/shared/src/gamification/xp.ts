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
  /**
   * Optional engagement counts (ratings given, comments written). Absent for
   * callers that only have the base watch stats (e.g. StatsResponse) — they
   * default to 0 and contribute nothing, keeping XP backward-compatible.
   */
  readonly ratingsCount?: number;
  readonly commentsCount?: number;
  /** Referral rewards: how many friends the user referred, and whether they were referred. */
  readonly referralsGiven?: number;
  readonly hasReferrer?: boolean;
}

/**
 * The XP each activity is worth — the single source of truth the "how points
 * work" UI reads so the explanation can never drift from the actual maths.
 */
export const XP_WEIGHTS = {
  runtimeMinute: 1,
  episode: 5,
  movie: 10,
  rating: 15,
  comment: 25,
  /** Per friend the user referred (parrain reward). */
  referral: 250,
  /** One-time bonus for having been referred (filleul reward). */
  referralWelcome: 250,
} as const;

/** Total XP for a set of activity counts. Monotonic: more activity → more XP. */
export function computeXp(inputs: XpInputs): number {
  const runtime = Math.max(0, inputs.episodesRuntimeMinutes) + Math.max(0, inputs.moviesRuntimeMinutes);
  const episodes = Math.max(0, inputs.watchedEpisodeCount);
  const movies = Math.max(0, inputs.watchedMovieCount);
  const ratings = Math.max(0, inputs.ratingsCount ?? 0);
  const comments = Math.max(0, inputs.commentsCount ?? 0);
  return Math.round(
    runtime * XP_WEIGHTS.runtimeMinute +
      episodes * XP_WEIGHTS.episode +
      movies * XP_WEIGHTS.movie +
      ratings * XP_WEIGHTS.rating +
      comments * XP_WEIGHTS.comment +
      referralXp(inputs),
  );
}

/** XP from referrals: per-friend reward + a one-time welcome bonus for being referred. */
function referralXp(inputs: XpInputs): number {
  return Math.max(0, inputs.referralsGiven ?? 0) * XP_WEIGHTS.referral + (inputs.hasReferrer ? XP_WEIGHTS.referralWelcome : 0);
}

export type XpSource = 'runtime' | 'episodes' | 'movies' | 'ratings' | 'comments' | 'referrals';

export interface XpBreakdownEntry {
  readonly source: XpSource;
  /** XP earned from this source. */
  readonly xp: number;
}

/**
 * Per-source XP contribution, for the points-explainer UI. The sum of every
 * entry's `xp` equals `computeXp(inputs)` (modulo the single final rounding),
 * so the breakdown is always faithful to the total shown elsewhere.
 */
export function xpBreakdown(inputs: XpInputs): XpBreakdownEntry[] {
  const runtime = Math.max(0, inputs.episodesRuntimeMinutes) + Math.max(0, inputs.moviesRuntimeMinutes);
  return [
    { source: 'runtime', xp: Math.round(runtime * XP_WEIGHTS.runtimeMinute) },
    { source: 'episodes', xp: Math.max(0, inputs.watchedEpisodeCount) * XP_WEIGHTS.episode },
    { source: 'movies', xp: Math.max(0, inputs.watchedMovieCount) * XP_WEIGHTS.movie },
    { source: 'ratings', xp: Math.max(0, inputs.ratingsCount ?? 0) * XP_WEIGHTS.rating },
    { source: 'comments', xp: Math.max(0, inputs.commentsCount ?? 0) * XP_WEIGHTS.comment },
    { source: 'referrals', xp: referralXp(inputs) },
  ];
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

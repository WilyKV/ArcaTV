import type { BlindTestConfig, BlindTestMediaFilter, BlindTestPoolItem, BlindTestPlaylist, BlindTestRound, BlindTestVisualMode } from './contract.js';
import { MCQ_CHOICE_COUNT } from './contract.js';
import { normalizeTitle } from './matching.js';
import { createRng, shuffleWith, type Rng } from './rng.js';

/**
 * Deterministic playlist generation — the heart of the blind test. Given the
 * user's library (as a pool of candidate titles) and a config, it draws the
 * requested number of shows/movies, orders them, assigns each round a visual
 * mode, and (for QCM) builds plausible distractor choices — all as a pure
 * function of `config.seed`, so the same seed always yields the same run.
 *
 * A round's `visualMode` is assigned even when it's `synopsis`: the player
 * fetches the overview lazily and falls back to the (always available) poster if
 * the synopsis is missing, so generation never needs the overview text and the
 * pool stays lean.
 */

function ratingOk(item: BlindTestPoolItem, ratingMin: number | null): boolean {
  if (ratingMin === null) return true;
  return item.rating !== null && item.rating >= ratingMin;
}

/**
 * Items eligible for a run: a poster is required (it's every round's universal
 * fallback), plus the optional minimum-rating filter.
 */
export function eligiblePool(pool: readonly BlindTestPoolItem[], ratingMin: number | null): BlindTestPoolItem[] {
  return pool.filter((item) => item.posterPath !== null && ratingOk(item, ratingMin));
}

export interface PoolAvailability {
  readonly shows: number;
  readonly movies: number;
  readonly total: number;
}

/** How many eligible shows/movies the pool offers — for the setup screen to clamp counts. */
export function availablePool(
  pool: readonly BlindTestPoolItem[],
  mediaFilter: BlindTestMediaFilter,
  ratingMin: number | null,
): PoolAvailability {
  const eligible = eligiblePool(pool, ratingMin);
  const shows = mediaFilter === 'movie' ? 0 : eligible.filter((i) => i.mediaType === 'show').length;
  const movies = mediaFilter === 'show' ? 0 : eligible.filter((i) => i.mediaType === 'movie').length;
  return { shows, movies, total: shows + movies };
}

/**
 * Picks up to `count` distractor titles for a QCM round: distinct from the
 * answer and from each other (by normalized title), preferring same-media-type
 * decoys before falling back to the other type. Deterministic via `rng`.
 */
function pickDistractors(
  answer: BlindTestPoolItem,
  pool: readonly BlindTestPoolItem[],
  count: number,
  rng: Rng,
): string[] {
  const answerKey = normalizeTitle(answer.title);
  const sameType = pool.filter((i) => i.mediaType === answer.mediaType && i.tmdbId !== answer.tmdbId);
  const otherType = pool.filter((i) => i.mediaType !== answer.mediaType);
  const ordered = [...shuffleWith(sameType, rng), ...shuffleWith(otherType, rng)];

  const chosen: string[] = [];
  const seen = new Set<string>([answerKey]);
  for (const candidate of ordered) {
    if (chosen.length >= count) break;
    const key = normalizeTitle(candidate.title);
    if (key.length === 0 || seen.has(key)) continue;
    seen.add(key);
    chosen.push(candidate.title);
  }
  return chosen;
}

function pickVisualMode(modes: readonly BlindTestVisualMode[], rng: Rng): BlindTestVisualMode {
  return modes[rng.int(modes.length)] ?? 'poster';
}

function buildRound(
  item: BlindTestPoolItem,
  index: number,
  config: BlindTestConfig,
  pool: readonly BlindTestPoolItem[],
  rng: Rng,
): BlindTestRound {
  const visualMode = pickVisualMode(config.visualModes, rng);

  let choices: string[] = [];
  let correctChoiceIndex: number | null = null;
  if (config.answerMode === 'mcq') {
    const distractors = pickDistractors(item, pool, MCQ_CHOICE_COUNT - 1, rng);
    const shuffled = shuffleWith([item.title, ...distractors], rng);
    choices = shuffled;
    correctChoiceIndex = shuffled.indexOf(item.title);
  }

  return {
    index,
    mediaType: item.mediaType,
    tmdbId: item.tmdbId,
    title: item.title,
    posterPath: item.posterPath,
    year: item.year,
    visualMode,
    choices,
    correctChoiceIndex,
  };
}

/**
 * Generates the full playlist. Counts are clamped to what the pool actually
 * offers, so asking for more shows than you've watched simply yields fewer
 * rounds rather than failing.
 */
export function generatePlaylist(pool: readonly BlindTestPoolItem[], config: BlindTestConfig): BlindTestPlaylist {
  const rng = createRng(config.seed);
  const eligible = eligiblePool(pool, config.ratingMin);
  const shows = eligible.filter((i) => i.mediaType === 'show');
  const movies = eligible.filter((i) => i.mediaType === 'movie');

  const wantShows = config.mediaFilter === 'movie' ? 0 : config.showCount;
  const wantMovies = config.mediaFilter === 'show' ? 0 : config.movieCount;

  const pickedShows = shuffleWith(shows, rng).slice(0, Math.min(wantShows, shows.length));
  const pickedMovies = shuffleWith(movies, rng).slice(0, Math.min(wantMovies, movies.length));
  const picked = shuffleWith([...pickedShows, ...pickedMovies], rng);

  const rounds = picked.map((item, index) => buildRound(item, index, config, eligible, rng));
  return { seed: config.seed, config, rounds };
}

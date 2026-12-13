import {
  MAX_BLIND_TEST_ROUND_COUNT,
  MAX_TIMER_SECONDS,
  MIN_TIMER_SECONDS,
  blindTestPlaylistSchema,
  type BlindTestAnswerMode,
  type BlindTestConfig,
  type BlindTestDifficulty,
  type BlindTestMediaFilter,
  type BlindTestPlaylist,
  type BlindTestVisualMode,
} from '@arcatv/shared';

/**
 * Serializes a run config into a compact, shareable set of URL search params (a
 * "défi"): a friend opening the link plays the SAME settings and seed. The
 * titles still come from the opener's OWN library — the seed only fixes the
 * settings + draw order, not which titles the other person has watched.
 */
const MEDIA_FILTERS: readonly BlindTestMediaFilter[] = ['both', 'show', 'movie'];
const ANSWER_MODES: readonly BlindTestAnswerMode[] = ['mcq', 'free', 'selfEval'];
const DIFFICULTIES: readonly BlindTestDifficulty[] = ['easy', 'normal', 'hard'];
const VISUAL_MODES: readonly BlindTestVisualMode[] = ['poster', 'synopsis', 'audio'];

export interface ChallengeSearch {
  readonly seed?: string;
  readonly media?: string;
  readonly shows?: string;
  readonly movies?: string;
  readonly modes?: string;
  readonly answer?: string;
  readonly diff?: string;
  readonly timer?: string;
  readonly rating?: string;
  readonly sd?: string;
  /** Base64url-encoded exact playlist (a fair "beat my score" friend challenge). */
  readonly p?: string;
  /** The challenger's score to beat (accompanies `p`). */
  readonly sc?: string;
}

export function challengeSearchFromConfig(config: BlindTestConfig): ChallengeSearch {
  const search: Record<string, string> = {
    seed: config.seed,
    media: config.mediaFilter,
    shows: String(config.showCount),
    movies: String(config.movieCount),
    modes: config.visualModes.join(','),
    answer: config.answerMode,
    diff: config.difficulty,
    timer: String(config.timerSeconds),
  };
  if (config.ratingMin !== null) search['rating'] = String(config.ratingMin);
  if (config.suddenDeath === true) search['sd'] = '1';
  return search;
}

/** Full shareable URL for the current environment. */
export function challengeUrlFromConfig(config: BlindTestConfig, origin: string): string {
  const params = new URLSearchParams(challengeSearchFromConfig(config) as Record<string, string>);
  return `${origin}/blind-test?${params.toString()}`;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function intInRange(value: unknown, min: number, max: number): number | undefined {
  const parsed = typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return undefined;
  return parsed;
}

/**
 * Parses raw search into a partial config, or null when there's no valid shared
 * challenge (no seed). Every field is validated/clamped — a hand-edited URL
 * never yields an out-of-range config.
 */
export function parseChallengeSearch(search: ChallengeSearch): Partial<BlindTestConfig> | null {
  const seed = typeof search.seed === 'string' && search.seed.trim().length > 0 ? search.seed.slice(0, 200) : undefined;
  if (seed === undefined) return null;

  const modes = (search.modes ?? '')
    .split(',')
    .map((m) => oneOf<BlindTestVisualMode>(m, VISUAL_MODES))
    .filter((m): m is BlindTestVisualMode => m !== undefined);

  const config: Partial<BlindTestConfig> = { seed };
  const media = oneOf<BlindTestMediaFilter>(search.media, MEDIA_FILTERS);
  if (media !== undefined) config.mediaFilter = media;
  const shows = intInRange(search.shows, 0, MAX_BLIND_TEST_ROUND_COUNT);
  if (shows !== undefined) config.showCount = shows;
  const movies = intInRange(search.movies, 0, MAX_BLIND_TEST_ROUND_COUNT);
  if (movies !== undefined) config.movieCount = movies;
  if (modes.length > 0) config.visualModes = modes;
  const answer = oneOf<BlindTestAnswerMode>(search.answer, ANSWER_MODES);
  if (answer !== undefined) config.answerMode = answer;
  const diff = oneOf<BlindTestDifficulty>(search.diff, DIFFICULTIES);
  if (diff !== undefined) config.difficulty = diff;
  const timer = intInRange(search.timer, MIN_TIMER_SECONDS, MAX_TIMER_SECONDS);
  if (timer !== undefined) config.timerSeconds = timer;
  const rating = intInRange(search.rating, 1, 10);
  if (rating !== undefined) config.ratingMin = rating;
  if (search.sd === '1') config.suddenDeath = true;

  return config;
}

// ---------------------------------------------------------------------------
// Exact challenge — encode the WHOLE playlist (same titles, same rounds) so a
// friend plays an identical game and their score is directly comparable. This
// is the fair, cheat-free "beat my score" duel: it needs no server (scores stay
// on-device) because both players answer the exact same questions.
// ---------------------------------------------------------------------------

/** UTF-8-safe base64url of a string. */
function toBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
}

/** Inverse of `toBase64Url`; throws on malformed input (callers catch). */
function fromBase64Url(value: string): string {
  const base64 = value.replace(/-/gu, '+').replace(/_/gu, '/');
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodePlaylist(playlist: BlindTestPlaylist): string {
  return toBase64Url(JSON.stringify(playlist));
}

/** Decodes + validates a shared playlist, or null when malformed/invalid. */
export function decodePlaylist(param: string): BlindTestPlaylist | null {
  try {
    const parsed: unknown = JSON.parse(fromBase64Url(param));
    const result = blindTestPlaylistSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** A full "beat my score" challenge URL: the exact playlist + the score to beat. */
export function exactChallengeUrl(playlist: BlindTestPlaylist, scoreToBeat: number, origin: string): string {
  const params = new URLSearchParams({ p: encodePlaylist(playlist), sc: String(scoreToBeat) });
  return `${origin}/blind-test?${params.toString()}`;
}

/**
 * The parsed challenge carried by a link, if any:
 *  - `exact`   : an identical playlist to play + a score to beat (the fair duel);
 *  - `settings`: only the settings/seed (plays from the opener's own library).
 */
export type ParsedChallenge =
  | { readonly kind: 'exact'; readonly playlist: BlindTestPlaylist; readonly scoreToBeat: number | null }
  | { readonly kind: 'settings'; readonly config: Partial<BlindTestConfig> };

/** Prefers an exact challenge (`p`) over a settings challenge (`seed`). */
export function parseChallenge(search: ChallengeSearch): ParsedChallenge | null {
  if (typeof search.p === 'string' && search.p.length > 0) {
    const playlist = decodePlaylist(search.p);
    if (playlist !== null) {
      const scoreToBeat = intInRange(search.sc, 0, Number.MAX_SAFE_INTEGER);
      return { kind: 'exact', playlist, scoreToBeat: scoreToBeat ?? null };
    }
  }
  const config = parseChallengeSearch(search);
  return config === null ? null : { kind: 'settings', config };
}

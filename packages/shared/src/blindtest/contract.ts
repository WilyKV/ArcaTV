import { z } from 'zod';

import { tmdbIdSchema } from '../contracts/catalog.contract.js';
import { trackedItemMediaTypeSchema } from '../contracts/tracking.contract.js';

/**
 * Contracts for the Blind Test feature — a guessing game generated entirely from
 * the user's OWN watched library (no external service in this slice). Kept in
 * `@arcatv/shared` so the pure game logic (generation, scoring, matching) and
 * its schemas are the single source of truth: the web player, its tests, and any
 * future server-side "défi du jour"/leaderboard all agree on the exact shapes.
 *
 * The whole feature is local-first and deterministic: a `seed` (a shareable
 * string) fully determines which titles are drawn, in what order, with which
 * QCM distractors — so the same seed replays an identical run on any device and
 * a date-seeded "daily" run is the same for everyone (see rng.ts).
 *
 * `.strict()` everywhere, same convention as the other contracts: an unexpected
 * field is a 400/parse error, never silently ignored.
 */

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------

/** Which media the playlist may draw from. `both` mixes shows and movies. */
export const blindTestMediaFilterSchema = z.enum(['show', 'movie', 'both']);
export type BlindTestMediaFilter = z.infer<typeof blindTestMediaFilterSchema>;

/**
 * How a round hides its answer (the "media" of the blind test):
 *  - `poster`  : the TMDB poster, heavily blurred, sharpening over the timer;
 *  - `synopsis`: the overview text with the title & its notable words redacted;
 *  - `audio`   : a 30s soundtrack/theme extract (resolved server-side), the
 *                classic "blind test". Falls back to the poster when no preview
 *                is found for a title.
 */
export const blindTestVisualModeSchema = z.enum(['poster', 'synopsis', 'audio']);
export type BlindTestVisualMode = z.infer<typeof blindTestVisualModeSchema>;

/**
 * How the player answers:
 *  - `mcq`     : four titles drawn from the library, one tap;
 *  - `free`    : type the title, matched fuzzily (accents/case/punctuation tolerant);
 *  - `selfEval`: reveal the answer, the player declares right/wrong themselves.
 */
export const blindTestAnswerModeSchema = z.enum(['mcq', 'free', 'selfEval']);
export type BlindTestAnswerMode = z.infer<typeof blindTestAnswerModeSchema>;

/** Difficulty preset — drives timer length and how much the media is hidden. */
export const blindTestDifficultySchema = z.enum(['easy', 'normal', 'hard']);
export type BlindTestDifficulty = z.infer<typeof blindTestDifficultySchema>;

/** How a single round ended. */
export const blindTestOutcomeSchema = z.enum(['correct', 'wrong', 'skipped', 'timeout']);
export type BlindTestOutcome = z.infer<typeof blindTestOutcomeSchema>;

// ---------------------------------------------------------------------------
// Pool item — one candidate title, projected from the user's library.
// ---------------------------------------------------------------------------

/**
 * A single title eligible for the blind test, as the web layer projects it from
 * the tracked-library read model. `overview` is optional/nullable because the
 * library read model does not carry it — the player fetches it lazily only for
 * synopsis rounds; a poster round needs only `posterPath`.
 */
export const blindTestPoolItemSchema = z
  .object({
    mediaType: trackedItemMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    title: z.string().min(1),
    posterPath: z.string().min(1).nullable(),
    /** Release/first-air year, for the reveal card and the "by decade" filter. */
    year: z.number().int().min(1870).max(2100).nullable(),
    /** The user's 1-10 rating, or null if unrated — enables a "min rating" filter. */
    rating: z.number().int().min(1).max(10).nullable(),
    overview: z.string().nullable().optional(),
  })
  .strict();

export type BlindTestPoolItem = z.infer<typeof blindTestPoolItemSchema>;

// ---------------------------------------------------------------------------
// Config — the setup screen's output, and the generator's input.
// ---------------------------------------------------------------------------

/** Hard ceiling on rounds of one media kind (guards absurd inputs / huge runs). */
export const MAX_BLIND_TEST_ROUND_COUNT = 50;
export const DEFAULT_TIMER_SECONDS = 30;
export const MIN_TIMER_SECONDS = 5;
export const MAX_TIMER_SECONDS = 120;
/** A QCM round always offers exactly this many choices (one correct + distractors). */
export const MCQ_CHOICE_COUNT = 4;

export const blindTestConfigSchema = z
  .object({
    mediaFilter: blindTestMediaFilterSchema,
    /** Number of shows to draw (ignored when mediaFilter is `movie`). */
    showCount: z.number().int().min(0).max(MAX_BLIND_TEST_ROUND_COUNT),
    /** Number of movies to draw (ignored when mediaFilter is `show`). */
    movieCount: z.number().int().min(0).max(MAX_BLIND_TEST_ROUND_COUNT),
    /** At least one visual mode; the generator picks per-round among these. */
    visualModes: z.array(blindTestVisualModeSchema).min(1),
    answerMode: blindTestAnswerModeSchema,
    difficulty: blindTestDifficultySchema,
    timerSeconds: z.number().int().min(MIN_TIMER_SECONDS).max(MAX_TIMER_SECONDS),
    /** Only draw titles rated at least this (1-10), or null for no rating filter. */
    ratingMin: z.number().int().min(1).max(10).nullable(),
    /**
     * "Mort subite": the run ends at the first missed round (wrong/skip/timeout).
     * Optional so older/serialized configs without it stay valid — absent means
     * a normal, full-length run.
     */
    suddenDeath: z.boolean().optional(),
    /** Shareable, reproducible seed (see rng.ts). */
    seed: z.string().min(1).max(200),
  })
  .strict();

export type BlindTestConfig = z.infer<typeof blindTestConfigSchema>;

// ---------------------------------------------------------------------------
// Playlist — the generated, ordered set of rounds.
// ---------------------------------------------------------------------------

export const blindTestRoundSchema = z
  .object({
    index: z.number().int().min(0),
    mediaType: trackedItemMediaTypeSchema,
    tmdbId: tmdbIdSchema,
    /** The correct answer (kept for reveal + self-eval + fuzzy matching). */
    title: z.string().min(1),
    posterPath: z.string().min(1).nullable(),
    year: z.number().int().min(1870).max(2100).nullable(),
    visualMode: blindTestVisualModeSchema,
    /**
     * QCM choices (titles), already shuffled; empty for non-`mcq` answer modes.
     * `correctChoiceIndex` points at the right one, or null when there are no
     * choices.
     */
    choices: z.array(z.string().min(1)),
    correctChoiceIndex: z.number().int().min(0).nullable(),
  })
  .strict();

export type BlindTestRound = z.infer<typeof blindTestRoundSchema>;

export const blindTestPlaylistSchema = z
  .object({
    seed: z.string().min(1),
    config: blindTestConfigSchema,
    rounds: z.array(blindTestRoundSchema),
  })
  .strict();

export type BlindTestPlaylist = z.infer<typeof blindTestPlaylistSchema>;

// ---------------------------------------------------------------------------
// Results — per-round outcome and the aggregate summary.
// ---------------------------------------------------------------------------

export const blindTestRoundResultSchema = z
  .object({
    roundIndex: z.number().int().min(0),
    outcome: blindTestOutcomeSchema,
    /** Milliseconds left on the timer at answer time (0 for timeout/skip). */
    msRemaining: z.number().int().min(0),
    /** Points awarded for this round (0 unless correct). */
    points: z.number().int().min(0),
    /** Combo length AFTER this round (0 when the round broke the combo). */
    combo: z.number().int().min(0),
  })
  .strict();

export type BlindTestRoundResult = z.infer<typeof blindTestRoundResultSchema>;

export const blindTestSummarySchema = z
  .object({
    seed: z.string().min(1),
    totalRounds: z.number().int().min(0),
    correctCount: z.number().int().min(0),
    /** 0-100. */
    accuracyPercent: z.number().int().min(0).max(100),
    score: z.number().int().min(0),
    bestCombo: z.number().int().min(0),
  })
  .strict();

export type BlindTestSummary = z.infer<typeof blindTestSummarySchema>;

// ---------------------------------------------------------------------------
// Local history — one saved past game (persisted client-side, local-first).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Audio preview — GET /blindtest/audio: resolves a 30s soundtrack/theme extract
// for a title via a server-side provider (see apps/api blindtest module). The
// title/mediaType/year come from the caller's own library round; NO user data
// is involved. `previewUrl` null is a valid "no extract found" state (the
// player falls back to the poster), never an error.
// ---------------------------------------------------------------------------

export const audioPreviewQuerySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    mediaType: trackedItemMediaTypeSchema,
    year: z.coerce.number().int().min(1870).max(2100).optional(),
  })
  .strict();

export type AudioPreviewQuery = z.infer<typeof audioPreviewQuerySchema>;

export const audioPreviewResponseSchema = z
  .object({
    /** 30s preview stream URL, or null when no match was found. */
    previewUrl: z.string().url().nullable(),
    trackName: z.string().nullable(),
    artistName: z.string().nullable(),
  })
  .strict();

export type AudioPreviewResponse = z.infer<typeof audioPreviewResponseSchema>;

export const blindTestHistoryEntrySchema = z
  .object({
    id: z.string().min(1),
    playedAt: z.string().datetime(),
    summary: blindTestSummarySchema,
    /** Echoed config bits worth showing in the history list, kept lean. */
    mediaFilter: blindTestMediaFilterSchema,
    answerMode: blindTestAnswerModeSchema,
    difficulty: blindTestDifficultySchema,
  })
  .strict();

export type BlindTestHistoryEntry = z.infer<typeof blindTestHistoryEntrySchema>;

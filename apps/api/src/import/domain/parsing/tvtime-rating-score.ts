import { MAX_RATING_SCORE, MIN_RATING_SCORE } from '@bingelog/shared';

/**
 * Pure domain function — no I/O, no Prisma, no NestJS DI. Converts one raw
 * TV Time export "score" column value into either a genuine `Rating.score`
 * or an explanation of why it isn't one.
 *
 * PRODUCT DECISION (reversible, mirrors `mapTvTimeMovieToTrackStatus`'s own
 * doc-comment convention): TV Time's export uses the SAME 1-10 integer scale
 * as `ratingScoreSchema`, so this is a passthrough/validator, not a
 * mathematical rescale. Out-of-range values are REJECTED, never clamped.
 */
export type TvTimeScoreResult =
  | { outcome: 'score'; value: number }
  | { outcome: 'ignored'; reason: string }
  | { outcome: 'invalid'; reason: string };

const INTEGER_PATTERN = /^-?\d+$/;

/**
 * Converts a raw TV Time export score string into a `TvTimeScoreResult`.
 * Never throws — malformed input is reported via `outcome`, not an exception.
 */
export function convertTvTimeScore(rawScore: string): TvTimeScoreResult {
  const trimmed = rawScore.trim();

  if (trimmed === '' || trimmed === '0') {
    return { outcome: 'ignored', reason: `"${rawScore}" is TV Time's "not rated" sentinel, not a genuine score` };
  }

  if (!INTEGER_PATTERN.test(trimmed)) {
    return { outcome: 'invalid', reason: `"${rawScore}" is not a valid integer score` };
  }

  const value = Number.parseInt(trimmed, 10);
  if (value < MIN_RATING_SCORE || value > MAX_RATING_SCORE) {
    return {
      outcome: 'invalid',
      reason: `"${rawScore}" is out of the ${MIN_RATING_SCORE}-${MAX_RATING_SCORE} rating scale`,
    };
  }

  return { outcome: 'score', value };
}

/**
 * Extracts the last '-'-delimited segment of a TV Time `vote_key` column
 * value — the raw score is always the trailing segment, robust to earlier
 * segments themselves containing internal dashes (e.g. a UUID component).
 * Returns `null` (never throws) when there is no '-' to split on, or when
 * `voteKey` is empty.
 */
export function extractScoreFromVoteKey(voteKey: string): string | null {
  if (voteKey === '') {
    return null;
  }

  const lastDashIndex = voteKey.lastIndexOf('-');
  if (lastDashIndex === -1) {
    return null;
  }

  return voteKey.slice(lastDashIndex + 1);
}

import { MAX_SEARCH_QUERY_LENGTH } from '@bingelog/shared';

import type { ImportItem } from '../model/import-item.js';
import { convertTvTimeScore, extractScoreFromVoteKey } from './tvtime-rating-score.js';

/**
 * Pure domain parser — no I/O, no TMDB client. It only ever sees one
 * already-split CSV row (`{ rowNumber, columns }`, as produced by
 * `parseCsv`) from `ratings-live-votes.csv` (docs/import-schema.md).
 *
 * DISPATCH PRIORITY (checked in this order):
 *   1. `movie_name` empty (after trim) -> `invalid`.
 *   2. trimmed `movie_name` longer than `MAX_MOVIE_NAME_LENGTH` -> `invalid`.
 *   3. `extractScoreFromVoteKey(vote_key)` returns `null` -> `invalid`.
 *   4. Otherwise, `convertTvTimeScore(extractedSegment)` and dispatch on its
 *      `outcome` ('ignored' / 'invalid' / 'score' -> `rated-movie`).
 *
 * See this file's spec (`ratings-movie.parser.spec.ts`) for the full
 * rationale.
 */

export interface MovieRatingRow {
  rowNumber: number;
  columns: Record<string, string>;
}

// Aligned with the real downstream TMDB search-query bound, same discipline
// as `movie.parser.ts`'s own `MAX_MOVIE_NAME_LENGTH`.
const MAX_MOVIE_NAME_LENGTH = MAX_SEARCH_QUERY_LENGTH;
const MOVIE_NAME_EMPTY_REASON = 'movie_name is empty — a rating with no movie identity cannot be resolved';
const MOVIE_NAME_TOO_LONG_REASON = `movie_name exceeds the maximum allowed length of ${MAX_MOVIE_NAME_LENGTH} characters`;
const VOTE_KEY_MALFORMED_REASON = 'vote_key has no trailing score segment to extract';

function column(row: MovieRatingRow, name: string): string {
  return row.columns[name] ?? '';
}

/** Discriminates one `ratings-live-votes.csv` row into a normalized `ImportItem`. */
export function parseMovieRatingRow(row: MovieRatingRow): ImportItem {
  const movieName = column(row, 'movie_name').trim();
  if (movieName === '') {
    return { kind: 'invalid', rowNumber: row.rowNumber, reason: MOVIE_NAME_EMPTY_REASON };
  }
  if (movieName.length > MAX_MOVIE_NAME_LENGTH) {
    return { kind: 'invalid', rowNumber: row.rowNumber, reason: MOVIE_NAME_TOO_LONG_REASON };
  }

  const rawScore = extractScoreFromVoteKey(column(row, 'vote_key'));
  if (rawScore === null) {
    return { kind: 'invalid', rowNumber: row.rowNumber, reason: VOTE_KEY_MALFORMED_REASON };
  }

  const result = convertTvTimeScore(rawScore);
  if (result.outcome === 'ignored') {
    return { kind: 'ignored', rowNumber: row.rowNumber, reason: result.reason };
  }
  if (result.outcome === 'invalid') {
    return { kind: 'invalid', rowNumber: row.rowNumber, reason: result.reason };
  }

  return { kind: 'rated-movie', rowNumber: row.rowNumber, movieName, score: result.value };
}

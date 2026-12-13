import type { ImportItem } from '../model/import-item.js';
import { convertTvTimeScore, extractScoreFromVoteKey } from './tvtime-rating-score.js';

/**
 * Pure domain parser — no I/O, no TVDB/TMDB client. It only ever sees one
 * already-split CSV row (`{ rowNumber, columns }`, as produced by
 * `parseCsv`) from `ratings-3-prod-episode_votes.csv`
 * (docs/import-schema.md).
 *
 * DISPATCH PRIORITY (checked in this order):
 *   1. `season_number` missing or non-numeric -> `invalid`.
 *   2. `episode_number` missing or non-numeric -> `invalid`.
 *   3. `extractScoreFromVoteKey(vote_key)` returns `null` -> `invalid`.
 *   4. Otherwise, `convertTvTimeScore(extractedSegment)` and dispatch on its
 *      `outcome` ('ignored' / 'invalid' / 'score' -> `rated-episode`).
 *
 * See this file's spec (`ratings-episode.parser.spec.ts`) for the full
 * rationale, including why episode ratings are unconditionally UNRESOLVED
 * in M1 (decided by the orchestrator, not this parser).
 */

export interface EpisodeRatingRow {
  rowNumber: number;
  columns: Record<string, string>;
}

const SEASON_NUMBER_INVALID_REASON = 'season_number is missing or not a valid non-negative integer';
const EPISODE_NUMBER_INVALID_REASON = 'episode_number is missing or not a valid non-negative integer';
const VOTE_KEY_MALFORMED_REASON = 'vote_key has no trailing score segment to extract';

function column(row: EpisodeRatingRow, name: string): string {
  return row.columns[name] ?? '';
}

/**
 * Load-bearing identity fields (`season_number`/`episode_number`), so unlike
 * `movie.parser.ts`'s tolerant `watch_count`, missing/non-numeric values are
 * never silently defaulted — same discipline as `tracking-v2.parser.ts`'s
 * `parsePositiveIntegerColumn`.
 */
function parseNonNegativeIntegerColumn(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  return Number(trimmed);
}

/** Discriminates one `ratings-3-prod-episode_votes.csv` row into a normalized `ImportItem`. */
export function parseEpisodeRatingRow(row: EpisodeRatingRow): ImportItem {
  const seasonNumber = parseNonNegativeIntegerColumn(column(row, 'season_number'));
  if (seasonNumber === null) {
    return { kind: 'invalid', rowNumber: row.rowNumber, reason: SEASON_NUMBER_INVALID_REASON };
  }

  const episodeNumber = parseNonNegativeIntegerColumn(column(row, 'episode_number'));
  if (episodeNumber === null) {
    return { kind: 'invalid', rowNumber: row.rowNumber, reason: EPISODE_NUMBER_INVALID_REASON };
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

  return {
    kind: 'rated-episode',
    rowNumber: row.rowNumber,
    seriesName: column(row, 'series_name'),
    seasonNumber,
    episodeNumber,
    score: result.value,
  };
}

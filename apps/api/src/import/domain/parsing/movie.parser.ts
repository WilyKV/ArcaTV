import { MAX_SEARCH_QUERY_LENGTH } from '@bingelog/shared';

import type { ImportItem } from '../model/import-item.js';

/**
 * Pure domain parser — no I/O, no TMDB client. It only ever sees one
 * already-split CSV row (`{ rowNumber, columns }`, as produced by
 * `parseCsv`) from `tracking-prod-records.csv`, the legacy, movie-only file
 * (docs/import-schema.md §3.2).
 *
 * DISPATCH PRIORITY (checked in this order):
 *   1. `movie_name` empty -> `ignored` (aggregate/total row).
 *   2. `type === 'list'` -> `ignored` (belongs to a list, out of scope here).
 *   3. otherwise -> `watched-movie`.
 *
 * See this file's spec (`movie-parser.spec.ts`) for the full rationale,
 * including the ⚠️ UNCERTAIN aggregate-row detection rule that needs
 * confirmation against a real export sample.
 */

export interface MovieTrackingRow {
  rowNumber: number;
  columns: Record<string, string>;
}

const AGGREGATE_ROW_REASON =
  'movie row is the tracking-prod-records.csv aggregate/total row (movie_name is empty), not an individual movie';
const LIST_ROW_REASON = 'movie row belongs to a list, handled by the lists import tranche';
const RELEASE_YEAR_PATTERN = /^(\d{4})-\d{2}-\d{2}$/;

// Aligned with the real downstream TMDB search-query bound
// (packages/shared/src/contracts/catalog.contract.ts) so an oversized
// movie_name is rejected here, before it can reach that constraint deep in
// the resolver pipeline.
const MAX_MOVIE_NAME_LENGTH = MAX_SEARCH_QUERY_LENGTH;
const MOVIE_NAME_TOO_LONG_REASON = `movie_name exceeds the maximum allowed length of ${MAX_MOVIE_NAME_LENGTH} characters`;

function column(row: MovieTrackingRow, name: string): string {
  return row.columns[name] ?? '';
}

function parseWatchCount(value: string): number {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return 0;
  }
  return Number(trimmed);
}

function parseReleaseYear(value: string): number | null {
  const match = RELEASE_YEAR_PATTERN.exec(value.trim());
  if (!match || !match[1]) {
    return null;
  }
  return Number(match[1]);
}

/** Discriminates one legacy movie-tracking CSV row into a normalized `ImportItem`. */
export function parseMovieRow(row: MovieTrackingRow): ImportItem {
  const movieName = column(row, 'movie_name');
  if (movieName === '') {
    return { kind: 'ignored', rowNumber: row.rowNumber, reason: AGGREGATE_ROW_REASON };
  }

  if (column(row, 'type') === 'list') {
    return { kind: 'ignored', rowNumber: row.rowNumber, reason: LIST_ROW_REASON };
  }

  if (movieName.trim().length > MAX_MOVIE_NAME_LENGTH) {
    return { kind: 'invalid', rowNumber: row.rowNumber, reason: MOVIE_NAME_TOO_LONG_REASON };
  }

  return {
    kind: 'watched-movie',
    rowNumber: row.rowNumber,
    movieName,
    releaseYear: parseReleaseYear(column(row, 'release_date')),
    watchCount: parseWatchCount(column(row, 'watch_count')),
    movieType: column(row, 'type').trim(),
  };
}

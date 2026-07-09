import type { ImportItem } from '../model/import-item.js';

/**
 * Pure domain parser — no I/O. It only ever sees one already-split CSV row
 * (`{ rowNumber, columns }`, as produced by `parseCsv`) from
 * `user_tv_show_data.csv` (docs/import-schema.md §3.4).
 *
 * DISPATCH RULE (checked in this order):
 *   1. `is_favorited` !== '1' -> `ignored` (not a favorited series; covers
 *      explicit '0', empty, and the column missing entirely).
 *   2. `is_favorited === '1'` but `tv_show_id` doesn't parse as a plain
 *      positive integer -> `invalid` (the only identifier this item has).
 *   3. otherwise -> `favorited-series`.
 */

export interface UserTvShowDataRow {
  rowNumber: number;
  columns: Record<string, string>;
}

const NOT_FAVORITED_REASON = 'row is not a favorited series (is_favorited is not "1")';
const MISSING_TV_SHOW_ID_REASON = 'user_tv_show_data row is missing a numeric tv_show_id';

function column(row: UserTvShowDataRow, name: string): string {
  return row.columns[name] ?? '';
}

// Bounds the accepted digit count comfortably above any real TheTVDB id
// (small integers today) while rejecting pathological/corrupted input long
// before it could cause floating-point precision loss or Infinity once
// passed to Number() -- see this file's spec, "FIX4" section.
const MAX_TV_SHOW_ID_DIGITS = 10;

function parsePositiveIntegerColumn(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed) || trimmed.length > MAX_TV_SHOW_ID_DIGITS) {
    return null;
  }
  return Number(trimmed);
}

/** Discriminates one `user_tv_show_data.csv` row into a normalized `ImportItem`. */
export function parseUserTvShowDataRow(row: UserTvShowDataRow): ImportItem {
  if (column(row, 'is_favorited') !== '1') {
    return { kind: 'ignored', rowNumber: row.rowNumber, reason: NOT_FAVORITED_REASON };
  }

  const showTvdbId = parsePositiveIntegerColumn(column(row, 'tv_show_id'));
  if (showTvdbId === null) {
    return { kind: 'invalid', rowNumber: row.rowNumber, reason: MISSING_TV_SHOW_ID_REASON };
  }

  return {
    kind: 'favorited-series',
    rowNumber: row.rowNumber,
    showTvdbId,
    seriesName: column(row, 'tv_show_name'),
  };
}

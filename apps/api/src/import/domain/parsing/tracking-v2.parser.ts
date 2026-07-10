import { parseTvTimeDate } from './date.util.js';
import type { ImportItem } from '../model/import-item.js';

/**
 * Pure domain parser — no I/O, no TMDB/TVDB client. It only ever sees one
 * already-split CSV row (`{ rowNumber, columns }`, as produced by
 * `parseCsv`) from `tracking-prod-records-v2.csv` and turns it into a
 * normalized `ImportItem`, discriminating on the prefix of the `key` column
 * (docs/import-schema.md §3.1):
 *
 *   - `watch-episode-{showUuid}-{episodeUuid}` -> `watched-episode`
 *   - `user-series-{uuid}`                     -> `followed-series`
 *   - `tracking-stats`                         -> `ignored`
 *   - anything else                            -> `unknown`
 *
 * A row that matches a known prefix but is missing the fields required to
 * build a meaningful item becomes `invalid` — reported, never thrown, never
 * dropped (InitialPrompt.md §5: "signaler, ne jamais supprimer
 * silencieusement").
 */

export interface TrackingV2Row {
  rowNumber: number;
  columns: Record<string, string>;
}

const WATCH_EPISODE_PREFIX = 'watch-episode';
const USER_SERIES_PREFIX = 'user-series';
const TRACKING_STATS_PREFIX = 'tracking-stats';

function column(row: TrackingV2Row, name: string): string {
  return row.columns[name] ?? '';
}

// Bounds the accepted digit count comfortably above any real TheTVDB id
// (small integers today) while rejecting pathological/corrupted input long
// before it could cause floating-point precision loss or Infinity once
// passed to Number() -- see this file's spec, "FIX4" section.
const MAX_ID_DIGITS = 10;

function parsePositiveIntegerColumn(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed) || trimmed.length > MAX_ID_DIGITS) {
    return null;
  }
  return Number(trimmed);
}

function invalidItem(rowNumber: number, reason: string): ImportItem {
  return { kind: 'invalid', rowNumber, reason };
}

function parseWatchEpisodeRow(row: TrackingV2Row): ImportItem {
  const showTvdbId = parsePositiveIntegerColumn(column(row, 's_id'));
  if (showTvdbId === null) {
    return invalidItem(row.rowNumber, 'watch-episode row is missing a numeric s_id');
  }

  const seasonNumber = parsePositiveIntegerColumn(column(row, 'season_number'));
  if (seasonNumber === null) {
    return invalidItem(row.rowNumber, 'watch-episode row is missing a numeric season_number');
  }

  const episodeNumber = parsePositiveIntegerColumn(column(row, 'episode_number'));
  if (episodeNumber === null) {
    return invalidItem(row.rowNumber, 'watch-episode row is missing a numeric episode_number');
  }

  return {
    kind: 'watched-episode',
    rowNumber: row.rowNumber,
    showTvdbId,
    seriesName: column(row, 'series_name'),
    seasonNumber,
    episodeNumber,
    episodeTvdbId: parsePositiveIntegerColumn(column(row, 'episode_id')),
    watchedAt: parseTvTimeDate(column(row, 'created_at')),
  };
}

function resolveFollowStatus(row: TrackingV2Row): 'following' | 'archived' | 'for-later' {
  if (column(row, 'is_archived') === 'true') {
    return 'archived';
  }
  if (column(row, 'is_for_later') === 'true') {
    return 'for-later';
  }
  return 'following';
}

function parseUserSeriesRow(row: TrackingV2Row): ImportItem {
  const showTvdbId = parsePositiveIntegerColumn(column(row, 's_id'));
  if (showTvdbId === null) {
    return invalidItem(row.rowNumber, 'user-series row is missing a numeric s_id');
  }

  return {
    kind: 'followed-series',
    rowNumber: row.rowNumber,
    showTvdbId,
    seriesName: column(row, 'series_name'),
    status: resolveFollowStatus(row),
    followedAt: parseTvTimeDate(column(row, 'followed_at')),
  };
}

/** Discriminates one tracking-v2 CSV row into a normalized `ImportItem`. */
export function parseTrackingV2Row(row: TrackingV2Row): ImportItem {
  const key = column(row, 'key');

  if (key.startsWith(WATCH_EPISODE_PREFIX)) {
    return parseWatchEpisodeRow(row);
  }
  if (key.startsWith(USER_SERIES_PREFIX)) {
    return parseUserSeriesRow(row);
  }
  if (key.startsWith(TRACKING_STATS_PREFIX)) {
    return { kind: 'ignored', rowNumber: row.rowNumber, reason: 'tracking-stats is an aggregate row, not an import item' };
  }

  return { kind: 'unknown', rowNumber: row.rowNumber, keyPrefix: key || 'unknown' };
}

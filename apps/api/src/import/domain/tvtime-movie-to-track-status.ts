import type { TrackStatus } from '@bingelog/shared';

/**
 * Maps a movie's `movieType` (the TRIMMED raw `type` CSV column, from the
 * `watched-movie` `ImportItem` variant produced by
 * `domain/parsing/movie.parser.ts`) to the internal `TrackStatus` enum. This
 * function never throws, regardless of the input string.
 *
 * BUG FIX (CLAUDE.md priority #1 — fiabilité de l'import): `watch_count` is
 * NEVER populated in a real `tracking-prod-records.csv` export, so it cannot
 * signal "already watched". The real signal is the `type` column:
 *   - `movieType === 'watch'` -> COMPLETED (the movie was genuinely watched,
 *     confirmed by a non-empty `watch_date_range_key` on real export rows).
 *   - anything else (`'towatch'`, `'follow'`, `''`, unrecognized) -> PLANNED.
 *
 * PRODUCT DECISION (reversible): a `follow` row carries no watch-date signal
 * at all, so absence of a watch date is deliberately never treated as
 * "watched" — we do not fabricate a COMPLETED status from a `follow` row,
 * however many legacy watch/rewatch counts it may carry. Never returns
 * WATCHING, PAUSED, or DROPPED.
 */
export function mapTvTimeMovieToTrackStatus(movieType: string): TrackStatus {
  return movieType === 'watch' ? 'COMPLETED' : 'PLANNED';
}

import type { TrackStatus } from '@bingelog/shared';

/**
 * Maps a movie's `watchCount` (from the `watched-movie` `ImportItem` variant
 * produced by `domain/parsing/movie.parser.ts`) to the internal `TrackStatus`
 * enum. `watchCount` is guaranteed to be a non-negative integer by that
 * parser, so this function never needs to defend against malformed input and
 * never throws.
 *
 * PRODUCT DECISION (reversible): TV Time's legacy movie export has no
 * separate watchlist/watched flag for movies — `watch_count` is the only
 * signal. At least one recorded watch is treated as COMPLETED; zero watches
 * is treated as PLANNED. Never returns WATCHING, PAUSED, or DROPPED.
 */
export function mapTvTimeMovieToTrackStatus(watchCount: number): TrackStatus {
  return watchCount >= 1 ? 'COMPLETED' : 'PLANNED';
}

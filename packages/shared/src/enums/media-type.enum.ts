import { z } from 'zod';

/**
 * Top-level catalog media type: a `Show` (series/anime) or a `Movie`.
 */
export const MediaType = {
  SHOW: 'SHOW',
  MOVIE: 'MOVIE',
} as const;

export type MediaType = (typeof MediaType)[keyof typeof MediaType];

export const mediaTypeSchema = z.nativeEnum(MediaType);

/**
 * What a `TrackedItem` can point at. A tracked item's target columns
 * (show_id / movie_id) are mutually exclusive in the database (CHECK constraint) —
 * this enum is the discriminator used at the application/contract layer.
 */
export const TrackedMediaType = {
  SHOW: 'SHOW',
  MOVIE: 'MOVIE',
} as const;

export type TrackedMediaType = (typeof TrackedMediaType)[keyof typeof TrackedMediaType];

export const trackedMediaTypeSchema = z.nativeEnum(TrackedMediaType);

/**
 * What a `Rating` can target. Ratings are allowed at a finer granularity than
 * tracking: a whole show, a single season, a single episode, or a movie. Exactly
 * one target column is set per row (CHECK constraint on the Rating table).
 */
export const RatableMediaType = {
  SHOW: 'SHOW',
  SEASON: 'SEASON',
  EPISODE: 'EPISODE',
  MOVIE: 'MOVIE',
} as const;

export type RatableMediaType = (typeof RatableMediaType)[keyof typeof RatableMediaType];

export const ratableMediaTypeSchema = z.nativeEnum(RatableMediaType);

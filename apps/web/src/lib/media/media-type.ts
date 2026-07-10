import { MediaType } from '@bingelog/shared';

/**
 * Bridges the upper-case `MediaType` enum ('SHOW' | 'MOVIE', used by
 * catalog/tracking DTOs) to the lower-case wire literals ('show' | 'movie')
 * used by detail routes and tracking mutations, so callers never re-declare
 * this mapping inline.
 */
export function toWireMediaType(mediaType: MediaType): 'show' | 'movie' {
  return mediaType === MediaType.SHOW ? 'show' : 'movie';
}

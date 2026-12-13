const TMDB_IMAGE_BASE_URL = 'https://image.tmdb.org/t/p';

/**
 * Builds a TMDB image URL for a poster, or `null` when there is no poster
 * path (e.g. an unreleased/unmatched title) so callers can fall back to a
 * placeholder instead of rendering a broken `<img>`.
 */
export function posterUrl(posterPath: string | null, size = 'w342'): string | null {
  if (posterPath === null) {
    return null;
  }
  return `${TMDB_IMAGE_BASE_URL}/${size}${posterPath}`;
}

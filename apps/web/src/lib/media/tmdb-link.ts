const TMDB_BASE_URL = 'https://www.themoviedb.org';

/**
 * Public TMDB page for a show/movie, so a user can open the full details on
 * TMDB itself. Mirrors TMDB's own path scheme (`/tv/:id`, `/movie/:id`).
 */
export function tmdbPageUrl(mediaType: 'show' | 'movie', tmdbId: number): string {
  const kind = mediaType === 'show' ? 'tv' : 'movie';
  return `${TMDB_BASE_URL}/${kind}/${String(tmdbId)}`;
}

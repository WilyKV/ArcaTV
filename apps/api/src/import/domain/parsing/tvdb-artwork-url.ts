/**
 * Pure domain parser — no I/O, no network fetch. Extracts a TVDB media
 * reference (media type + numeric id) from a `thetvdb.com` artwork URL, the
 * only place a TVDB id is recoverable for list items sourced from the
 * `lists` column of `lists-prod-lists.csv` (see `lists.parser.ts`).
 *
 * Recognizes four path shapes — see this file's spec for the full contract
 * and which shapes are confirmed against real export data vs. inferred by
 * symmetry:
 *   1. `.../banners/v4/movie/<id>/...`   -> movie
 *   2. `.../banners/movies/<id>/...`     -> movie
 *   3. `.../banners/v4/series/<id>/...`  -> show
 *   4. `.../banners/series/<id>/...`     -> show
 *
 * The host is deliberately NOT validated — this function only inspects a
 * string, it never fetches the URL, so an allow-list would buy no security
 * and only add fragility if TV Time serves artwork from a different CDN.
 */

const ARTWORK_PATH_PATTERN = /\/banners\/(?:v4\/)?(movie|movies|series)\/(\d+)\//;

export function extractTvdbRefFromArtworkUrl(url: string): { mediaType: 'show' | 'movie'; tvdbId: number } | null {
  if (typeof url !== 'string' || url === '') {
    return null;
  }

  const match = ARTWORK_PATH_PATTERN.exec(url);
  if (match === null) {
    return null;
  }

  const [, segment, idSegment] = match;
  const mediaType = segment === 'series' ? 'show' : 'movie';
  return { mediaType, tvdbId: Number(idSegment) };
}

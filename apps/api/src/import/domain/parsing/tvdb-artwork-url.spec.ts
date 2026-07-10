import { describe, expect, it } from '@jest/globals';

import { extractTvdbRefFromArtworkUrl } from './tvdb-artwork-url.js';

/**
 * Pure domain parser — no I/O, no network fetch of the URL itself, just
 * string inspection. TV Time's GDPR export never gives a plain TVDB id for
 * *list* items (see `lists.parser.spec.ts`'s NOTE) — the only place a TVDB
 * id is recoverable is embedded in a `thetvdb.com` artwork URL (`posters`/
 * `fanart` arrays inside a Go-map, `lists-prod-lists.csv`'s `lists` column,
 * confirmed against `data/export/lists-prod-lists.csv` row 2).
 *
 * ============================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================
 * Production file to create: `apps/api/src/import/domain/parsing/tvdb-artwork-url.ts`
 *
 *   export function extractTvdbRefFromArtworkUrl(
 *     url: string,
 *   ): { mediaType: 'show' | 'movie'; tvdbId: number } | null
 *
 * FOUR path shapes to recognize (all observed or symmetrically inferred —
 * see per-test comments below for which is which):
 *   1. `.../banners/v4/movie/<id>/...`   -> movie   (REAL DATA, row 2 posters)
 *   2. `.../banners/movies/<id>/...`     -> movie   (REAL DATA, row 2 fanart)
 *   3. `.../banners/v4/series/<id>/...`  -> show    (⚠️ UNCONFIRMED — inferred
 *      by symmetry with (1); our only real sample (`data/export/lists-prod-lists.csv`)
 *      has zero series artwork URLs to confirm against. Row 4's series items
 *      use a *different*, URL-less shape entirely — a bare `id:<n>` field,
 *      see `lists.parser.spec.ts`. Flag to product/QA if a real export ever
 *      contradicts this pattern.)
 *   4. `.../banners/series/<id>/...`     -> show    (⚠️ UNCONFIRMED, same caveat)
 *
 * Matching rules pinned down by the tests below:
 *   - The id segment must be a run of ASCII digits immediately between two
 *     `/`; a non-numeric or empty id segment -> null.
 *   - The path segment right before the id must be EXACTLY `movie`, `movies`,
 *     or `series` (bracketed by `/`) — a segment merely *containing* one of
 *     those words as a substring (e.g. `moviesbla`) must NOT match. This
 *     matters: a careless `url.includes('movies')` check would misfire.
 *   - The host is NOT validated (no `artworks.thetvdb.com` allow-list). This
 *     function only extracts an id from a string — it never fetches the URL
 *     — so restricting the host buys no security and only adds fragility if
 *     TV Time ever serves artwork from a different subdomain/CDN.
 *   - Never throws, for any input (empty string, `null`-ish coerced to
 *     string upstream, garbage, adversarial input). Malformed input -> `null`.
 * ============================================================
 */
describe('extractTvdbRefFromArtworkUrl', () => {
  describe('movie URLs', () => {
    it('should extract the movie tvdbId from a v4 "banners/v4/movie/<id>/" URL (real row-2 posters shape)', () => {
      const result = extractTvdbRefFromArtworkUrl(
        'https://artworks.thetvdb.com/banners/v4/movie/132598/posters/64b79d6e0aac2.jpg',
      );

      expect(result).toEqual({ mediaType: 'movie', tvdbId: 132598 });
    });

    it('should extract the movie tvdbId from a legacy "banners/movies/<id>/" URL (real row-2 fanart shape)', () => {
      const result = extractTvdbRefFromArtworkUrl(
        'https://artworks.thetvdb.com/banners/movies/8101/backgrounds/8101.jpg',
      );

      expect(result).toEqual({ mediaType: 'movie', tvdbId: 8101 });
    });

    it('should extract the movie tvdbId regardless of the trailing filename shape', () => {
      const result = extractTvdbRefFromArtworkUrl(
        'https://artworks.thetvdb.com/banners/movies/9940/backgrounds/9940.jpg',
      );

      expect(result).toEqual({ mediaType: 'movie', tvdbId: 9940 });
    });
  });

  describe('show (series) URLs — symmetric with movie patterns, unconfirmed against a real sample', () => {
    it('should extract the show tvdbId from a "banners/v4/series/<id>/" URL', () => {
      const result = extractTvdbRefFromArtworkUrl(
        'https://artworks.thetvdb.com/banners/v4/series/121361/posters/abcd.jpg',
      );

      expect(result).toEqual({ mediaType: 'show', tvdbId: 121361 });
    });

    it('should extract the show tvdbId from a "banners/series/<id>/" URL', () => {
      const result = extractTvdbRefFromArtworkUrl(
        'https://artworks.thetvdb.com/banners/series/121361/backgrounds/abcd.jpg',
      );

      expect(result).toEqual({ mediaType: 'show', tvdbId: 121361 });
    });
  });

  describe('non-matches', () => {
    it('should return null for a non-artwork URL', () => {
      expect(extractTvdbRefFromArtworkUrl('https://example.com/some/random/image.jpg')).toBeNull();
    });

    it('should return null for an artwork-looking URL with a non-numeric id segment', () => {
      expect(
        extractTvdbRefFromArtworkUrl('https://artworks.thetvdb.com/banners/movies/abc123/backgrounds/x.jpg'),
      ).toBeNull();
    });

    it('should return null for an artwork-looking URL with an empty id segment', () => {
      expect(
        extractTvdbRefFromArtworkUrl('https://artworks.thetvdb.com/banners/movies//backgrounds/x.jpg'),
      ).toBeNull();
    });

    it('should not match a path segment that merely contains "movies"/"series" as a substring', () => {
      expect(
        extractTvdbRefFromArtworkUrl('https://artworks.thetvdb.com/banners/moviesbla/132598/posters/x.jpg'),
      ).toBeNull();
      expect(
        extractTvdbRefFromArtworkUrl('https://artworks.thetvdb.com/banners/seriesish/121361/posters/x.jpg'),
      ).toBeNull();
    });

    it('should return null for an empty string', () => {
      expect(extractTvdbRefFromArtworkUrl('')).toBeNull();
    });

    it('should return null for a Go "<nil>" sentinel (seen in the same export column family)', () => {
      expect(extractTvdbRefFromArtworkUrl('<nil>')).toBeNull();
    });

    it('should never throw on adversarial/malformed input', () => {
      const adversarialInputs = [
        'not a url at all',
        'https://',
        '/banners/movies/',
        '/banners/movies/132598',
        'https://artworks.thetvdb.com/banners/v4/movie/',
        '   ',
        'https://artworks.thetvdb.com/banners/movies/12/34/56/backgrounds/x.jpg',
      ];

      for (const input of adversarialInputs) {
        expect(() => extractTvdbRefFromArtworkUrl(input)).not.toThrow();
      }
    });
  });

  describe('host tolerance', () => {
    it('should not enforce a specific host — only the path shape matters (documented decision, see file header NOTE)', () => {
      const result = extractTvdbRefFromArtworkUrl('https://cdn.example.net/banners/v4/movie/132598/posters/x.jpg');

      expect(result).toEqual({ mediaType: 'movie', tvdbId: 132598 });
    });
  });
});

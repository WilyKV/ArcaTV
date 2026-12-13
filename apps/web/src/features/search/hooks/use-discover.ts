import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { CatalogDiscoverResponse, MediaSearchResult } from '@arcatv/shared';

import { getRecommendations, getTrending } from '../../../lib/api/endpoints/catalog.api.js';
import { listFavorites } from '../../../lib/api/endpoints/favorites.storage.js';

/** How many favorites to seed recommendations from, and how many rows to show. */
const MAX_SEEDS = 4;
const MAX_RECOMMENDATIONS = 18;

export function useTrending(): UseQueryResult<CatalogDiscoverResponse> {
  return useQuery({
    queryKey: ['catalog', 'trending'],
    queryFn: getTrending,
  });
}

function dedupeKey(hit: MediaSearchResult): string {
  return `${hit.mediaType}:${String(hit.tmdbId)}`;
}

/**
 * Recommendations based on the user's own preferences: seed TMDB "more like
 * this" from a handful of favorites, then merge, de-duplicate, and drop titles
 * the user has already favorited. Returns an empty list when there are no
 * favorites yet (the Explore page then hides the section). Shares the
 * `['favorites']` query-key prefix so favoriting a new title refreshes the row.
 */
export function useRecommendations(): UseQueryResult<CatalogDiscoverResponse> {
  return useQuery({
    queryKey: ['catalog', 'recommendations', 'from-favorites'],
    queryFn: async (): Promise<CatalogDiscoverResponse> => {
      const favorites = await listFavorites();
      const seeds = favorites.items.slice(0, MAX_SEEDS);
      if (seeds.length === 0) return { results: [] };

      // Favorites carry a lowercase mediaType ('show'/'movie'); search hits use
      // the uppercase MediaType enum ('SHOW'/'MOVIE'). Normalize to the hit's
      // casing so a seed is actually excluded from its own recommendations.
      const seeded = new Set(seeds.map((favorite) => `${favorite.mediaType.toUpperCase()}:${String(favorite.tmdbId)}`));
      const perSeed = await Promise.all(
        seeds.map((favorite) =>
          getRecommendations(favorite.mediaType, favorite.tmdbId).then(
            (response) => response.results,
            () => [] as MediaSearchResult[],
          ),
        ),
      );

      const seen = new Set<string>();
      const results: MediaSearchResult[] = [];
      for (const hit of perSeed.flat()) {
        const key = dedupeKey(hit);
        if (seeded.has(key) || seen.has(key)) continue;
        seen.add(key);
        results.push(hit);
        if (results.length >= MAX_RECOMMENDATIONS) break;
      }
      return { results };
    },
  });
}

import type { CatalogDiscoverResponse, MediaSearchResult } from '@arcatv/shared';

import type { CatalogMediaType } from '../ports/catalog-media-type.js';

/**
 * Backs `GET /catalog/{shows,movies}/:tmdbId/recommendations` (Explore page's
 * preference-based row): TMDB "more like this" for a seed the client picked
 * from the user's favorites/top-rated. Called directly by CatalogController and
 * *throws* TmdbUnavailableError on provider failure; an empty set is a normal
 * success (a niche seed can legitimately have no recommendations).
 */
export interface RecommendationsProviderPort {
  getRecommendations(query: { mediaType: CatalogMediaType; tmdbId: number }): Promise<MediaSearchResult[]>;
}

export interface GetRecommendationsUseCaseDeps {
  tmdbProvider: RecommendationsProviderPort;
}

export class GetRecommendationsUseCase {
  constructor(private readonly deps: GetRecommendationsUseCaseDeps) {}

  async execute(query: { mediaType: CatalogMediaType; tmdbId: number }): Promise<CatalogDiscoverResponse> {
    return { results: await this.deps.tmdbProvider.getRecommendations(query) };
  }
}

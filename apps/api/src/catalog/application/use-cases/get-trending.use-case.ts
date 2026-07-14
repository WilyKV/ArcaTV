import type { CatalogDiscoverResponse, MediaSearchResult } from '@arcatv/shared';

/**
 * Backs `GET /catalog/trending` (Explore page's "du moment" row): returns
 * TMDB's cross-media trending feed as normalized search hits. Called directly
 * by CatalogController and *throws* TmdbUnavailableError on provider failure
 * (same contract as SearchCatalogUseCase) — an empty feed is a normal success.
 */
export interface TrendingProviderPort {
  getTrending(): Promise<MediaSearchResult[]>;
}

export interface GetTrendingUseCaseDeps {
  tmdbProvider: TrendingProviderPort;
}

export class GetTrendingUseCase {
  constructor(private readonly deps: GetTrendingUseCaseDeps) {}

  async execute(): Promise<CatalogDiscoverResponse> {
    return { results: await this.deps.tmdbProvider.getTrending() };
  }
}

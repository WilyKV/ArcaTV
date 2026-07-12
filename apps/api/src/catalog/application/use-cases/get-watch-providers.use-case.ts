import type { WatchProvidersResponse } from '@bingelog/shared';

import { MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import type { CatalogMediaType } from '../ports/catalog-media-type.js';

/**
 * Fetches a show/movie's watch providers directly from TMDB — no DB
 * caching/sync step (E5 tranche 1, "Où regarder"): availability changes far
 * too often, and far too cheaply from TMDB's side, for a cache row to be
 * worth it. Mirrors `GetMovieDetailsUseCase`'s direct-provider-call + catch
 * pattern, deliberately NOT the sync-then-read pattern of
 * `GetShowAggregateUseCase`/`GetMovieAggregateUseCase`.
 */

export interface GetWatchProvidersTmdbProviderPort {
  fetchWatchProviders(query: {
    mediaType: CatalogMediaType;
    tmdbId: number;
    region: string;
  }): Promise<WatchProvidersResponse>;
}

export interface GetWatchProvidersUseCaseDeps {
  tmdbProvider: GetWatchProvidersTmdbProviderPort;
}

export type GetWatchProvidersResult =
  | { status: 'ok'; data: WatchProvidersResponse }
  | { status: 'not_found' }
  | { status: 'provider_error'; retryable: boolean };

export class GetWatchProvidersUseCase {
  constructor(private readonly deps: GetWatchProvidersUseCaseDeps) {}

  async execute(query: {
    mediaType: CatalogMediaType;
    tmdbId: number;
    region?: string;
  }): Promise<GetWatchProvidersResult> {
    const region = query.region ?? 'FR';
    try {
      const data = await this.deps.tmdbProvider.fetchWatchProviders({
        mediaType: query.mediaType,
        tmdbId: query.tmdbId,
        region,
      });
      return { status: 'ok', data };
    } catch (error) {
      return this.toProviderFailureResult(error);
    }
  }

  private toProviderFailureResult(error: unknown): GetWatchProvidersResult {
    if (error instanceof MediaNotFoundError) {
      return { status: 'not_found' };
    }
    if (error instanceof TmdbUnavailableError) {
      return { status: 'provider_error', retryable: error.retryable };
    }
    throw error;
  }
}

import { Injectable } from '@nestjs/common';
import type { MovieFiche } from '@bingelog/shared';

import type { GetMovieDetailsTmdbProviderPort } from '../application/use-cases/get-movie-details.use-case.js';
import { TmdbHttpClient } from './tmdb-http-client.js';

/**
 * Adapts `TmdbHttpClient.getMovieDetails` to the `fetchMovieDetails` name
 * `GetMovieDetailsUseCase`'s provider port expects — mirrors
 * get-or-sync-show-tmdb-provider.adapter.ts's pure rename for shows.
 *
 * review m1/m2: `implements GetMovieDetailsTmdbProviderPort` so a drift
 * between this adapter's method and the port's shape is a compile error
 * here, at the adapter, instead of surfacing only where it's injected —
 * mirrors `GetOrSyncShowTmdbProviderAdapter`, which stays a real (if thin)
 * rename adapter for the same reason `SearchCatalogTmdbProviderAdapter` did
 * NOT: that one was a pure pass-through (identical name and signature to
 * `TmdbHttpClient.searchByTitle`) and was removed by this same review pass
 * in favor of injecting `TmdbHttpClient` directly (see catalog.module.ts).
 */
@Injectable()
export class GetMovieDetailsTmdbProviderAdapter implements GetMovieDetailsTmdbProviderPort {
  constructor(private readonly client: TmdbHttpClient) {}

  fetchMovieDetails(tmdbId: number): Promise<MovieFiche> {
    return this.client.getMovieDetails(tmdbId);
  }
}

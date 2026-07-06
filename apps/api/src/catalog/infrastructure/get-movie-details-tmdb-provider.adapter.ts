import { Injectable } from '@nestjs/common';
import type { MovieFiche } from '@bingelog/shared';

import { TmdbHttpClient } from './tmdb-http-client.js';

/**
 * Adapts `TmdbHttpClient.getMovieDetails` to the `fetchMovieDetails` name
 * `GetMovieDetailsUseCase`'s provider port expects — mirrors
 * get-or-sync-show-tmdb-provider.adapter.ts's pure rename for shows.
 */
@Injectable()
export class GetMovieDetailsTmdbProviderAdapter {
  constructor(private readonly client: TmdbHttpClient) {}

  fetchMovieDetails(tmdbId: number): Promise<MovieFiche> {
    return this.client.getMovieDetails(tmdbId);
  }
}

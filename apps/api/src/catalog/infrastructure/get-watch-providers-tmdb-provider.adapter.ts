import { Injectable } from '@nestjs/common';
import type { WatchProvidersResponse } from '@bingelog/shared';

import type { GetWatchProvidersTmdbProviderPort } from '../application/use-cases/get-watch-providers.use-case.js';
import type { CatalogMediaType } from '../application/ports/catalog-media-type.js';
import { TmdbHttpClient } from './tmdb-http-client.js';

/**
 * Adapts `TmdbHttpClient.getWatchProviders` to the `fetchWatchProviders` name
 * `GetWatchProvidersUseCase`'s provider port expects — mirrors
 * get-movie-details-tmdb-provider.adapter.ts's pure rename. Delegates
 * entirely to the injected `TmdbHttpClient` (no other method is called on
 * it), which is what lets an e2e test override the whole `TmdbHttpClient` DI
 * value with a bare `{ getWatchProviders }` mock (see
 * catalog-watch-providers-http.e2e-spec.ts).
 */
@Injectable()
export class GetWatchProvidersTmdbProviderAdapter implements GetWatchProvidersTmdbProviderPort {
  constructor(private readonly client: TmdbHttpClient) {}

  fetchWatchProviders(query: {
    mediaType: CatalogMediaType;
    tmdbId: number;
    region: string;
  }): Promise<WatchProvidersResponse> {
    return this.client.getWatchProviders(query);
  }
}

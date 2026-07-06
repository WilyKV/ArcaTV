import { Injectable } from '@nestjs/common';

import type { ShowDetails } from './tmdb-http-client.js';
import { TmdbHttpClient } from './tmdb-http-client.js';

/**
 * Adapts TmdbHttpClient's `getShowDetails` to the `fetchShowDetails` name
 * GetOrSyncShowUseCase's provider port expects. Now that the port is typed
 * directly against `@bingelog/shared`'s `ShowFiche`/`SeasonFiche`/
 * `EpisodeFiche` (the same shapes `TmdbHttpClient.getShowDetails` already
 * returns), there is nothing left to rebuild or reshape — this is a pure
 * rename.
 */
@Injectable()
export class GetOrSyncShowTmdbProviderAdapter {
  constructor(private readonly client: TmdbHttpClient) {}

  fetchShowDetails(tmdbId: number): Promise<ShowDetails> {
    return this.client.getShowDetails(tmdbId);
  }
}

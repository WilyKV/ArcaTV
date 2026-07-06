import { Injectable } from '@nestjs/common';

import { TmdbHttpClient } from './tmdb-http-client.js';

/**
 * Adapts TmdbHttpClient (searchByTitle / getShowDetails / getMovieDetails /
 * findByExternalId) to the `fetchShowDetails` name and opaque-payload shape
 * GetOrSyncShowUseCase's provider port expects. Rebuilds each fiche via
 * object spread so the returned value is a fresh literal — structurally
 * compatible with the use-case's intentionally-opaque payload types, without
 * asking GetOrSyncShowUseCase to know anything about TMDB's concrete fields.
 */
@Injectable()
export class GetOrSyncShowTmdbProviderAdapter {
  constructor(private readonly client: TmdbHttpClient) {}

  async fetchShowDetails(tmdbId: number) {
    const details = await this.client.getShowDetails(tmdbId);
    return {
      show: { ...details.show },
      seasons: details.seasons.map((entry) => ({
        season: { ...entry.season },
        episodes: entry.episodes.map((episode) => ({ ...episode })),
      })),
    };
  }
}

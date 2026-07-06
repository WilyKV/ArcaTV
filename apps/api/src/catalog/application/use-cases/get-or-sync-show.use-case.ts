import { MediaNotFoundError, TmdbUnavailableError } from '../../domain/errors.js';
import type { ClockPort } from '../ports/clock.port.js';

/**
 * Fetches (and caches) the full show + seasons + episodes tree from TMDB,
 * serving a fresh cache row without hitting the provider (InitialPrompt.md
 * §5/§8: cache serveur des métadonnées). Idempotent by tmdbId: refreshing an
 * existing row updates it in place, it never creates a duplicate. Crucially,
 * this use-case NEVER deletes a season/episode — even though the cache
 * repository port exposes delete methods (e.g. for a future admin cleanup
 * job), a season/episode removed upstream on TMDB must never cascade into
 * deleting a local user relation (watch history, ratings...).
 */

export interface ShowSyncPayload {
  tmdbId: number;
  [key: string]: unknown;
}

export interface SeasonSyncPayload {
  seasonNumber: number;
  [key: string]: unknown;
}

export interface EpisodeSyncPayload {
  episodeNumber: number;
  [key: string]: unknown;
}

export interface ShowCacheRecord {
  id: string;
  tmdbId: number;
  metadataSyncedAt: Date | null;
}

export interface GetOrSyncShowCacheRepositoryPort {
  findByTmdbId(tmdbId: number): Promise<ShowCacheRecord | null>;
  upsertShow(input: { tmdbId: number; data: ShowSyncPayload }): Promise<ShowCacheRecord>;
  upsertSeason(input: {
    showId: string;
    seasonNumber: number;
    data: SeasonSyncPayload;
  }): Promise<{ id: string }>;
  upsertEpisode(input: {
    seasonId: string;
    episodeNumber: number;
    data: EpisodeSyncPayload;
  }): Promise<{ id: string }>;
  deleteSeason(seasonId: string): Promise<void>;
  deleteEpisode(episodeId: string): Promise<void>;
}

export interface GetOrSyncShowTmdbProviderPort {
  fetchShowDetails(tmdbId: number): Promise<{
    show: ShowSyncPayload;
    seasons: Array<{ season: SeasonSyncPayload; episodes: EpisodeSyncPayload[] }>;
  }>;
}

export interface GetOrSyncShowUseCaseDeps {
  cacheRepository: GetOrSyncShowCacheRepositoryPort;
  tmdbProvider: GetOrSyncShowTmdbProviderPort;
  clock: ClockPort;
  freshnessTtlMs: number;
}

export type GetOrSyncShowResult =
  | { status: 'synced'; showId: string }
  | { status: 'not_found' }
  | { status: 'provider_error'; retryable: boolean };

export class GetOrSyncShowUseCase {
  constructor(private readonly deps: GetOrSyncShowUseCaseDeps) {}

  async execute(tmdbId: number): Promise<GetOrSyncShowResult> {
    const cached = await this.deps.cacheRepository.findByTmdbId(tmdbId);
    if (cached !== null && this.isFresh(cached.metadataSyncedAt)) {
      return { status: 'synced', showId: cached.id };
    }

    try {
      const payload = await this.deps.tmdbProvider.fetchShowDetails(tmdbId);
      const show = await this.deps.cacheRepository.upsertShow({ tmdbId, data: payload.show });
      await this.syncSeasons(show.id, payload.seasons);
      return { status: 'synced', showId: show.id };
    } catch (error) {
      return this.toProviderFailureResult(error);
    }
  }

  private isFresh(metadataSyncedAt: Date | null): boolean {
    if (metadataSyncedAt === null) {
      return false;
    }
    const ageMs = this.deps.clock.now().getTime() - metadataSyncedAt.getTime();
    return ageMs <= this.deps.freshnessTtlMs;
  }

  private async syncSeasons(
    showId: string,
    seasons: Array<{ season: SeasonSyncPayload; episodes: EpisodeSyncPayload[] }>,
  ): Promise<void> {
    for (const { season, episodes } of seasons) {
      const seasonRecord = await this.deps.cacheRepository.upsertSeason({
        showId,
        seasonNumber: season.seasonNumber,
        data: season,
      });
      await this.syncEpisodes(seasonRecord.id, episodes);
    }
  }

  private async syncEpisodes(seasonId: string, episodes: EpisodeSyncPayload[]): Promise<void> {
    for (const episode of episodes) {
      await this.deps.cacheRepository.upsertEpisode({
        seasonId,
        episodeNumber: episode.episodeNumber,
        data: episode,
      });
    }
  }

  private toProviderFailureResult(error: unknown): GetOrSyncShowResult {
    if (error instanceof MediaNotFoundError) {
      return { status: 'not_found' };
    }
    if (error instanceof TmdbUnavailableError) {
      return { status: 'provider_error', retryable: error.retryable };
    }
    throw error;
  }
}

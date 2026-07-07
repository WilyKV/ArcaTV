import { RatingMediaNotFoundError, RatingProviderUnavailableError, RatingTargetNotFoundError } from '../../domain/errors.js';
import type { RatingRecord } from '../rating-record.js';

/**
 * Backs `POST /api/v1/ratings` — the single, target-polymorphic UPSERT
 * endpoint. Reuses the EXISTING catalog use-cases (`GetOrSyncShowUseCase` /
 * `GetMovieDetailsUseCase`) via structural `Pick<..., 'execute'>` ports, same
 * pattern as `CreateTrackedItemUseCase` / `AddFavoriteUseCase`.
 */

type SyncResult<Key extends string> =
  | ({ status: 'synced' } & Record<Key, string>)
  | { status: 'not_found' }
  | { status: 'provider_error'; retryable: boolean };

export interface GetOrSyncShowPort {
  execute(tmdbId: number): Promise<SyncResult<'showId'>>;
}

export interface GetMovieDetailsPort {
  execute(tmdbId: number): Promise<SyncResult<'movieId'>>;
}

export interface SeasonReaderPort {
  findByShowTmdbAndNumber(showTmdbId: number, seasonNumber: number): Promise<{ id: string } | null>;
}

export interface EpisodeReaderPort {
  findByShowTmdbSeasonEpisode(
    showTmdbId: number,
    seasonNumber: number,
    episodeNumber: number,
  ): Promise<{ id: string } | null>;
}

interface UpsertResult {
  record: RatingRecord;
  created: boolean;
}

export interface UpsertRatingRepositoryPort {
  upsertForShow(input: { userId: string; showId: string; score: number; comment: string | null }): Promise<UpsertResult>;
  upsertForSeason(input: {
    userId: string;
    seasonId: string;
    score: number;
    comment: string | null;
  }): Promise<UpsertResult>;
  upsertForEpisode(input: {
    userId: string;
    episodeId: string;
    score: number;
    comment: string | null;
  }): Promise<UpsertResult>;
  upsertForMovie(input: { userId: string; movieId: string; score: number; comment: string | null }): Promise<UpsertResult>;
}

export interface UpsertRatingUseCaseDeps {
  ratingRepository: UpsertRatingRepositoryPort;
  getOrSyncShow: GetOrSyncShowPort;
  getMovieDetails: GetMovieDetailsPort;
  seasonReader: SeasonReaderPort;
  episodeReader: EpisodeReaderPort;
}

export type UpsertRatingInput =
  | { userId: string; targetType: 'show'; tmdbId: number; score: number; comment?: string }
  | { userId: string; targetType: 'movie'; tmdbId: number; score: number; comment?: string }
  | { userId: string; targetType: 'season'; showTmdbId: number; seasonNumber: number; score: number; comment?: string }
  | {
      userId: string;
      targetType: 'episode';
      showTmdbId: number;
      seasonNumber: number;
      episodeNumber: number;
      score: number;
      comment?: string;
    };

/** Narrows a catalog sync result to its `synced` branch, or throws. */
function assertSynced<Key extends string>(
  result: SyncResult<Key>,
): asserts result is { status: 'synced' } & Record<Key, string> {
  if (result.status === 'not_found') {
    throw new RatingMediaNotFoundError();
  }
  if (result.status === 'provider_error') {
    throw new RatingProviderUnavailableError(result.retryable);
  }
}

export class UpsertRatingUseCase {
  constructor(private readonly deps: UpsertRatingUseCaseDeps) {}

  async execute(input: UpsertRatingInput): Promise<RatingRecord> {
    const { record } = await this.executeDetailed(input);
    return record;
  }

  async executeDetailed(input: UpsertRatingInput): Promise<UpsertResult> {
    const comment = input.comment ?? null;
    switch (input.targetType) {
      case 'show':
        return this.upsertShow(input.userId, input.tmdbId, input.score, comment);
      case 'movie':
        return this.upsertMovie(input.userId, input.tmdbId, input.score, comment);
      case 'season':
        return this.upsertSeason(input.userId, input.showTmdbId, input.seasonNumber, input.score, comment);
      case 'episode':
        return this.upsertEpisode(
          input.userId,
          input.showTmdbId,
          input.seasonNumber,
          input.episodeNumber,
          input.score,
          comment,
        );
    }
  }

  private async upsertShow(
    userId: string,
    tmdbId: number,
    score: number,
    comment: string | null,
  ): Promise<UpsertResult> {
    const synced = await this.deps.getOrSyncShow.execute(tmdbId);
    assertSynced(synced);
    return this.deps.ratingRepository.upsertForShow({ userId, showId: synced.showId, score, comment });
  }

  private async upsertMovie(
    userId: string,
    tmdbId: number,
    score: number,
    comment: string | null,
  ): Promise<UpsertResult> {
    const synced = await this.deps.getMovieDetails.execute(tmdbId);
    assertSynced(synced);
    return this.deps.ratingRepository.upsertForMovie({ userId, movieId: synced.movieId, score, comment });
  }

  private async upsertSeason(
    userId: string,
    showTmdbId: number,
    seasonNumber: number,
    score: number,
    comment: string | null,
  ): Promise<UpsertResult> {
    const synced = await this.deps.getOrSyncShow.execute(showTmdbId);
    assertSynced(synced);
    const season = await this.deps.seasonReader.findByShowTmdbAndNumber(showTmdbId, seasonNumber);
    if (season === null) {
      throw new RatingTargetNotFoundError();
    }
    return this.deps.ratingRepository.upsertForSeason({ userId, seasonId: season.id, score, comment });
  }

  private async upsertEpisode(
    userId: string,
    showTmdbId: number,
    seasonNumber: number,
    episodeNumber: number,
    score: number,
    comment: string | null,
  ): Promise<UpsertResult> {
    const synced = await this.deps.getOrSyncShow.execute(showTmdbId);
    assertSynced(synced);
    const episode = await this.deps.episodeReader.findByShowTmdbSeasonEpisode(showTmdbId, seasonNumber, episodeNumber);
    if (episode === null) {
      throw new RatingTargetNotFoundError();
    }
    return this.deps.ratingRepository.upsertForEpisode({ userId, episodeId: episode.id, score, comment });
  }
}

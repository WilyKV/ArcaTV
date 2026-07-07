import { RatingNotFoundError } from '../../domain/errors.js';
import type { RatingRecord } from '../rating-record.js';

/**
 * Backs `GET /api/v1/ratings/by-target?targetType=...`. Read-only: unlike
 * `UpsertRatingUseCase`, fetching a rating by target NEVER triggers a
 * catalog get-or-sync — it resolves the target strictly from whatever is
 * ALREADY cached locally.
 *
 * DECISION: this use-case ALWAYS either returns the rating record or throws
 * `RatingNotFoundError` (404) — there is no bare `null`-body 200 response,
 * whether the miss is because the target itself doesn't resolve in the
 * catalog cache OR because the target resolves fine but the caller simply
 * has no rating for it yet (ADR-0009 uniform-404 convention).
 */
export interface GetRatingByTargetRepositoryPort {
  findByUserAndShow(userId: string, showId: string): Promise<RatingRecord | null>;
  findByUserAndSeason(userId: string, seasonId: string): Promise<RatingRecord | null>;
  findByUserAndEpisode(userId: string, episodeId: string): Promise<RatingRecord | null>;
  findByUserAndMovie(userId: string, movieId: string): Promise<RatingRecord | null>;
}

export interface ShowReaderPort {
  findByTmdbId(tmdbId: number): Promise<{ id: string } | null>;
}

export interface MovieReaderPort {
  findByTmdbId(tmdbId: number): Promise<{ id: string } | null>;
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

export interface GetRatingByTargetUseCaseDeps {
  ratingRepository: GetRatingByTargetRepositoryPort;
  showReader: ShowReaderPort;
  movieReader: MovieReaderPort;
  seasonReader: SeasonReaderPort;
  episodeReader: EpisodeReaderPort;
}

export type RatingByTargetInput =
  | { userId: string; targetType: 'show'; tmdbId: number }
  | { userId: string; targetType: 'movie'; tmdbId: number }
  | { userId: string; targetType: 'season'; showTmdbId: number; seasonNumber: number }
  | { userId: string; targetType: 'episode'; showTmdbId: number; seasonNumber: number; episodeNumber: number };

function assertFound<T>(value: T | null): asserts value is T {
  if (value === null) {
    throw new RatingNotFoundError();
  }
}

export class GetRatingByTargetUseCase {
  constructor(private readonly deps: GetRatingByTargetUseCaseDeps) {}

  async execute(input: RatingByTargetInput): Promise<RatingRecord> {
    switch (input.targetType) {
      case 'show':
        return this.forShow(input.userId, input.tmdbId);
      case 'movie':
        return this.forMovie(input.userId, input.tmdbId);
      case 'season':
        return this.forSeason(input.userId, input.showTmdbId, input.seasonNumber);
      case 'episode':
        return this.forEpisode(input.userId, input.showTmdbId, input.seasonNumber, input.episodeNumber);
    }
  }

  private async forShow(userId: string, tmdbId: number): Promise<RatingRecord> {
    const show = await this.deps.showReader.findByTmdbId(tmdbId);
    assertFound(show);
    const record = await this.deps.ratingRepository.findByUserAndShow(userId, show.id);
    assertFound(record);
    return record;
  }

  private async forMovie(userId: string, tmdbId: number): Promise<RatingRecord> {
    const movie = await this.deps.movieReader.findByTmdbId(tmdbId);
    assertFound(movie);
    const record = await this.deps.ratingRepository.findByUserAndMovie(userId, movie.id);
    assertFound(record);
    return record;
  }

  private async forSeason(userId: string, showTmdbId: number, seasonNumber: number): Promise<RatingRecord> {
    const show = await this.deps.showReader.findByTmdbId(showTmdbId);
    assertFound(show);
    const season = await this.deps.seasonReader.findByShowTmdbAndNumber(showTmdbId, seasonNumber);
    assertFound(season);
    const record = await this.deps.ratingRepository.findByUserAndSeason(userId, season.id);
    assertFound(record);
    return record;
  }

  private async forEpisode(
    userId: string,
    showTmdbId: number,
    seasonNumber: number,
    episodeNumber: number,
  ): Promise<RatingRecord> {
    const show = await this.deps.showReader.findByTmdbId(showTmdbId);
    assertFound(show);
    const episode = await this.deps.episodeReader.findByShowTmdbSeasonEpisode(showTmdbId, seasonNumber, episodeNumber);
    assertFound(episode);
    const record = await this.deps.ratingRepository.findByUserAndEpisode(userId, episode.id);
    assertFound(record);
    return record;
  }
}

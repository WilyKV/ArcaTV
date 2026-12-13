import { describe, expect, it, jest } from '@jest/globals';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/ratings/by-target?targetType=...`. Read-only: unlike
 * `UpsertRatingUseCase`, fetching a rating by target NEVER triggers a catalog
 * get-or-sync — it resolves the target strictly from whatever is ALREADY
 * cached locally (mirrors `GetListUseCase`'s "read-only, never syncs" doc
 * comment in apps/api/src/lists/application/use-cases/get-list.use-case.ts).
 *
 * DECISION (documented here since the task brief left it open — "200 ou 404
 * fonctionnel si aucune note"): this use-case ALWAYS either returns the
 * rating record or throws `RatingNotFoundError` (404) — there is no bare
 * `null`-body 200 response. This applies uniformly whether the "no rating"
 * outcome is because the target itself doesn't resolve in the catalog cache
 * (show/movie/season/episode never synced) OR because the target resolves
 * fine but the caller simply has no rating for it yet — both are the exact
 * same "you have no rating here" fact from the caller's point of view, so
 * both map to the identical `RatingNotFoundError`/404, consistent with the
 * uniform-404 convention this module follows everywhere else (ADR-0009).
 *
 * Expected contract (apps/api/src/ratings/application/use-cases/get-rating-by-target.use-case.ts):
 *
 *   interface GetRatingByTargetRepositoryPort {
 *     findByUserAndShow(userId: string, showId: string): Promise<RatingRecord | null>;
 *     findByUserAndSeason(userId: string, seasonId: string): Promise<RatingRecord | null>;
 *     findByUserAndEpisode(userId: string, episodeId: string): Promise<RatingRecord | null>;
 *     findByUserAndMovie(userId: string, movieId: string): Promise<RatingRecord | null>;
 *   }
 *
 *   // Read-only catalog lookups — NOT getOrSyncShow/getMovieDetails (those
 *   // sync from TMDB; this use-case only reads what is already cached).
 *   interface ShowReaderPort { findByTmdbId(tmdbId: number): Promise<{ id: string } | null>; }
 *   interface MovieReaderPort { findByTmdbId(tmdbId: number): Promise<{ id: string } | null>; }
 *   interface SeasonReaderPort { findByShowTmdbAndNumber(showTmdbId: number, seasonNumber: number): Promise<{ id: string } | null>; }
 *   interface EpisodeReaderPort { findByShowTmdbSeasonEpisode(showTmdbId: number, seasonNumber: number, episodeNumber: number): Promise<{ id: string } | null>; }
 *
 *   class GetRatingByTargetUseCase {
 *     constructor(deps: {
 *       ratingRepository: GetRatingByTargetRepositoryPort;
 *       showReader: ShowReaderPort;
 *       movieReader: MovieReaderPort;
 *       seasonReader: SeasonReaderPort;
 *       episodeReader: EpisodeReaderPort;
 *     });
 *     execute(input: RatingByTargetInput & { userId: string }): Promise<RatingRecord>;
 *   }
 * ============================================================================
 */

import { RatingNotFoundError } from '../../domain/errors.js';
import { GetRatingByTargetUseCase } from './get-rating-by-target.use-case.js';

interface RatingRecord {
  id: string;
  userId: string;
  showId: string | null;
  seasonId: string | null;
  episodeId: string | null;
  movieId: string | null;
  score: number;
  comment: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const USER_ID = 'user-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');
const SHOW_TMDB_ID = 1399;
const MOVIE_TMDB_ID = 438631;

function buildRecord(overrides: Partial<RatingRecord> = {}): RatingRecord {
  return {
    id: 'rating-1',
    userId: USER_ID,
    showId: 'show-1',
    seasonId: null,
    episodeId: null,
    movieId: null,
    score: 8,
    comment: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const ratingRepository = {
    findByUserAndShow: jest.fn((_userId: string, _showId: string): Promise<RatingRecord | null> => Promise.resolve(buildRecord())),
    findByUserAndSeason: jest.fn(
      (_userId: string, _seasonId: string): Promise<RatingRecord | null> =>
        Promise.resolve(buildRecord({ showId: null, seasonId: 'season-1' })),
    ),
    findByUserAndEpisode: jest.fn(
      (_userId: string, _episodeId: string): Promise<RatingRecord | null> =>
        Promise.resolve(buildRecord({ showId: null, episodeId: 'episode-1' })),
    ),
    findByUserAndMovie: jest.fn(
      (_userId: string, _movieId: string): Promise<RatingRecord | null> =>
        Promise.resolve(buildRecord({ showId: null, movieId: 'movie-1' })),
    ),
  };
  const showReader = {
    findByTmdbId: jest.fn((_tmdbId: number): Promise<{ id: string } | null> => Promise.resolve({ id: 'show-1' })),
  };
  const movieReader = {
    findByTmdbId: jest.fn((_tmdbId: number): Promise<{ id: string } | null> => Promise.resolve({ id: 'movie-1' })),
  };
  const seasonReader = {
    findByShowTmdbAndNumber: jest.fn(
      (_showTmdbId: number, _seasonNumber: number): Promise<{ id: string } | null> =>
        Promise.resolve({ id: 'season-1' }),
    ),
  };
  const episodeReader = {
    findByShowTmdbSeasonEpisode: jest.fn(
      (_showTmdbId: number, _seasonNumber: number, _episodeNumber: number): Promise<{ id: string } | null> =>
        Promise.resolve({ id: 'episode-1' }),
    ),
  };

  return { ratingRepository, showReader, movieReader, seasonReader, episodeReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetRatingByTargetUseCase {
  return new GetRatingByTargetUseCase(deps);
}

describe('GetRatingByTargetUseCase', () => {
  describe('show target', () => {
    it('should resolve the show read-only, then return the caller\'s rating for it', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID });

      expect(deps.showReader.findByTmdbId).toHaveBeenCalledWith(SHOW_TMDB_ID);
      expect(deps.ratingRepository.findByUserAndShow).toHaveBeenCalledWith(USER_ID, 'show-1');
      expect(result.showId).toBe('show-1');
    });

    it('should throw RatingNotFoundError (never trigger a sync) when the show is not in the catalog cache at all', async () => {
      const deps = createDeps();
      deps.showReader.findByTmdbId.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: 999999999 }),
      ).rejects.toBeInstanceOf(RatingNotFoundError);
      expect(deps.ratingRepository.findByUserAndShow).not.toHaveBeenCalled();
    });

    it('should throw RatingNotFoundError when the show resolves but the caller has no rating for it', async () => {
      const deps = createDeps();
      deps.ratingRepository.findByUserAndShow.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID }),
      ).rejects.toBeInstanceOf(RatingNotFoundError);
    });
  });

  describe('movie target', () => {
    it('should resolve via movieReader (not showReader) and return the caller\'s rating', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, targetType: 'movie', tmdbId: MOVIE_TMDB_ID });

      expect(deps.movieReader.findByTmdbId).toHaveBeenCalledWith(MOVIE_TMDB_ID);
      expect(deps.showReader.findByTmdbId).not.toHaveBeenCalled();
      expect(result.movieId).toBe('movie-1');
    });
  });

  describe('season target', () => {
    it('should resolve via showReader + seasonReader, then return the rating', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        userId: USER_ID,
        targetType: 'season',
        showTmdbId: SHOW_TMDB_ID,
        seasonNumber: 1,
      });

      expect(deps.showReader.findByTmdbId).toHaveBeenCalledWith(SHOW_TMDB_ID);
      expect(deps.seasonReader.findByShowTmdbAndNumber).toHaveBeenCalledWith(SHOW_TMDB_ID, 1);
      expect(deps.ratingRepository.findByUserAndSeason).toHaveBeenCalledWith(USER_ID, 'season-1');
      expect(result.seasonId).toBe('season-1');
    });

    it('should throw RatingNotFoundError when the show is not cached at all', async () => {
      const deps = createDeps();
      deps.showReader.findByTmdbId.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'season', showTmdbId: 999999999, seasonNumber: 1 }),
      ).rejects.toBeInstanceOf(RatingNotFoundError);
    });

    it('should throw RatingNotFoundError when the show is cached but that season number is not', async () => {
      const deps = createDeps();
      deps.seasonReader.findByShowTmdbAndNumber.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'season', showTmdbId: SHOW_TMDB_ID, seasonNumber: 99 }),
      ).rejects.toBeInstanceOf(RatingNotFoundError);
    });
  });

  describe('episode target', () => {
    it('should resolve via showReader + episodeReader, then return the rating', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        userId: USER_ID,
        targetType: 'episode',
        showTmdbId: SHOW_TMDB_ID,
        seasonNumber: 1,
        episodeNumber: 1,
      });

      expect(deps.episodeReader.findByShowTmdbSeasonEpisode).toHaveBeenCalledWith(SHOW_TMDB_ID, 1, 1);
      expect(deps.ratingRepository.findByUserAndEpisode).toHaveBeenCalledWith(USER_ID, 'episode-1');
      expect(result.episodeId).toBe('episode-1');
    });

    it('should throw RatingNotFoundError when the episode does not resolve', async () => {
      const deps = createDeps();
      deps.episodeReader.findByShowTmdbSeasonEpisode.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({
          userId: USER_ID,
          targetType: 'episode',
          showTmdbId: SHOW_TMDB_ID,
          seasonNumber: 1,
          episodeNumber: 999,
        }),
      ).rejects.toBeInstanceOf(RatingNotFoundError);
    });
  });
});

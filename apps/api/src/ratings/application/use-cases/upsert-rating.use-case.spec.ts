import { describe, expect, it, jest } from '@jest/globals';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Pure use-case unit test with mocked ports — no network, no Prisma. Backs
 * `POST /api/v1/ratings` (the single, target-polymorphic UPSERT endpoint).
 * `userId` ALWAYS comes from `@CurrentUser()` (never the request body — see
 * `upsertRatingSchema` in @bingelog/shared, which has no `userId` field at
 * all), so this use-case's `execute()` input carries `userId` as a plain
 * constructor argument, not something parsed off the wire.
 *
 * Expected contract for the (not-yet-written) production code
 * (apps/api/src/ratings/application/use-cases/upsert-rating.use-case.ts):
 *
 *   export interface RatingRecord {
 *     id: string;
 *     userId: string;
 *     showId: string | null;
 *     seasonId: string | null;
 *     episodeId: string | null;
 *     movieId: string | null;
 *     score: number;
 *     comment: string | null;
 *     createdAt: Date;
 *     updatedAt: Date;
 *   }
 *
 *   // Reuses the EXISTING catalog use-cases directly via structural
 *   // Pick<..., 'execute'> ports — same pattern as tracking's
 *   // CreateTrackedItemUseCase / favorites' AddFavoriteUseCase.
 *   type GetOrSyncShowResult = { status: 'synced'; showId: string } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean };
 *   type GetMovieDetailsResult = { status: 'synced'; movieId: string } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean };
 *   interface GetOrSyncShowPort { execute(tmdbId: number): Promise<GetOrSyncShowResult>; }
 *   interface GetMovieDetailsPort { execute(tmdbId: number): Promise<GetMovieDetailsResult>; }
 *
 *   // Wraps the two NEW catalog read methods (see the catalog RED-phase
 *   // prerequisite: apps/api/src/catalog/infrastructure/
 *   // prisma-catalog-cache.repository.spec.ts and
 *   // apps/api/test/catalog-cache.integration-spec.ts).
 *   interface SeasonReaderPort {
 *     findByShowTmdbAndNumber(showTmdbId: number, seasonNumber: number): Promise<{ id: string } | null>;
 *   }
 *   interface EpisodeReaderPort {
 *     findByShowTmdbSeasonEpisode(showTmdbId: number, seasonNumber: number, episodeNumber: number): Promise<{ id: string } | null>;
 *   }
 *
 *   // Repository dispatches on target: exactly one of showId/seasonId/
 *   // episodeId/movieId is passed, matching the Rating model's four
 *   // partial @@unique([userId, xId]) constraints. Idempotent UPSERT
 *   // (ADR-0010): the repository performs a real Prisma `upsert` keyed on
 *   // the relevant compound unique index (mirrors
 *   // PrismaCatalogCacheRepository.upsertShow's `prisma.show.upsert(...)`
 *   // pattern) and reports `created: boolean` so the controller can answer
 *   // 201 (new) vs 200 (updated) — mirrors CreateTrackedItemUseCase /
 *   // AddFavoriteUseCase's `executeDetailed`.
 *   interface UpsertRatingRepositoryPort {
 *     upsertForShow(input: { userId: string; showId: string; score: number; comment: string | null }): Promise<{ record: RatingRecord; created: boolean }>;
 *     upsertForSeason(input: { userId: string; seasonId: string; score: number; comment: string | null }): Promise<{ record: RatingRecord; created: boolean }>;
 *     upsertForEpisode(input: { userId: string; episodeId: string; score: number; comment: string | null }): Promise<{ record: RatingRecord; created: boolean }>;
 *     upsertForMovie(input: { userId: string; movieId: string; score: number; comment: string | null }): Promise<{ record: RatingRecord; created: boolean }>;
 *   }
 *
 *   class UpsertRatingUseCase {
 *     constructor(deps: {
 *       ratingRepository: UpsertRatingRepositoryPort;
 *       getOrSyncShow: GetOrSyncShowPort;
 *       getMovieDetails: GetMovieDetailsPort;
 *       seasonReader: SeasonReaderPort;
 *       episodeReader: EpisodeReaderPort;
 *     });
 *     execute(input: UpsertRatingInput): Promise<RatingRecord>;
 *     executeDetailed(input: UpsertRatingInput): Promise<{ record: RatingRecord; created: boolean }>;
 *   }
 *
 *   type UpsertRatingInput =
 *     | { userId: string; targetType: 'show'; tmdbId: number; score: number; comment?: string }
 *     | { userId: string; targetType: 'movie'; tmdbId: number; score: number; comment?: string }
 *     | { userId: string; targetType: 'season'; showTmdbId: number; seasonNumber: number; score: number; comment?: string }
 *     | { userId: string; targetType: 'episode'; showTmdbId: number; seasonNumber: number; episodeNumber: number; score: number; comment?: string };
 *
 * Resolution behavior per target (decisions locked in by this spec):
 *   - show/movie: resolved DIRECTLY via getOrSyncShow/getMovieDetails
 *     (tmdbId). `{ status: 'not_found' }` -> RatingMediaNotFoundError (404).
 *     `{ status: 'provider_error', retryable }` -> RatingProviderUnavailableError
 *     (503).
 *   - season/episode: the SHOW is synced first via
 *     `getOrSyncShow.execute(showTmdbId)` (hydrates seasons/episodes into the
 *     catalog cache) — same not_found/provider_error mapping as show. ONLY
 *     once that succeeds does the use-case call `seasonReader`/`episodeReader`
 *     to resolve the season/episode NUMBER to an internal id; a `null` result
 *     there means the show exists but that season/episode number doesn't ->
 *     RatingTargetNotFoundError (404), DISTINCT from RatingMediaNotFoundError.
 *   - Every target: once resolved to an internal id, delegates to the
 *     matching `ratingRepository.upsertFor*` method — the use-case itself
 *     never touches Prisma and never pre-checks existence (idempotence is the
 *     repository's job, mirrors AddFavoriteUseCase's "trust `created`
 *     verbatim" convention).
 * ============================================================================
 */

import { RatingMediaNotFoundError, RatingProviderUnavailableError, RatingTargetNotFoundError } from '../../domain/errors.js';
import type { GetMovieDetailsPort, GetOrSyncShowPort } from './upsert-rating.use-case.js';
import { UpsertRatingUseCase } from './upsert-rating.use-case.js';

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
    showId: null,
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
    upsertForShow: jest.fn(
      (input: { userId: string; showId: string; score: number; comment: string | null }) =>
        Promise.resolve({
          record: buildRecord({ userId: input.userId, showId: input.showId, score: input.score, comment: input.comment }),
          created: true,
        }),
    ),
    upsertForSeason: jest.fn(
      (input: { userId: string; seasonId: string; score: number; comment: string | null }) =>
        Promise.resolve({
          record: buildRecord({ userId: input.userId, seasonId: input.seasonId, score: input.score, comment: input.comment }),
          created: true,
        }),
    ),
    upsertForEpisode: jest.fn(
      (input: { userId: string; episodeId: string; score: number; comment: string | null }) =>
        Promise.resolve({
          record: buildRecord({ userId: input.userId, episodeId: input.episodeId, score: input.score, comment: input.comment }),
          created: true,
        }),
    ),
    upsertForMovie: jest.fn(
      (input: { userId: string; movieId: string; score: number; comment: string | null }) =>
        Promise.resolve({
          record: buildRecord({ userId: input.userId, movieId: input.movieId, score: input.score, comment: input.comment }),
          created: true,
        }),
    ),
  };
  const getOrSyncShow = {
    execute: jest.fn<GetOrSyncShowPort['execute']>((_tmdbId: number) =>
      Promise.resolve({ status: 'synced' as const, showId: 'show-1' }),
    ),
  };
  const getMovieDetails = {
    execute: jest.fn<GetMovieDetailsPort['execute']>((_tmdbId: number) =>
      Promise.resolve({ status: 'synced' as const, movieId: 'movie-1' }),
    ),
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

  return { ratingRepository, getOrSyncShow, getMovieDetails, seasonReader, episodeReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): UpsertRatingUseCase {
  return new UpsertRatingUseCase(deps);
}

describe('UpsertRatingUseCase', () => {
  describe('show target', () => {
    it('should sync via getOrSyncShow, then upsert a show rating', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9 });

      expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(SHOW_TMDB_ID);
      expect(deps.ratingRepository.upsertForShow).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, showId: 'show-1', score: 9 }),
      );
      expect(result.showId).toBe('show-1');
    });

    it('should never touch seasonReader/episodeReader for a show target', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9 });

      expect(deps.seasonReader.findByShowTmdbAndNumber).not.toHaveBeenCalled();
      expect(deps.episodeReader.findByShowTmdbSeasonEpisode).not.toHaveBeenCalled();
    });

    it('should pass an optional comment through to the repository', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9, comment: 'Great!' });

      expect(deps.ratingRepository.upsertForShow).toHaveBeenCalledWith(expect.objectContaining({ comment: 'Great!' }));
    });

    it('should pass comment as null when omitted', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9 });

      expect(deps.ratingRepository.upsertForShow).toHaveBeenCalledWith(expect.objectContaining({ comment: null }));
    });

    it('should throw RatingMediaNotFoundError and never call the repository when TMDB has no such show', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: 999999999, score: 5 }),
      ).rejects.toBeInstanceOf(RatingMediaNotFoundError);
      expect(deps.ratingRepository.upsertForShow).not.toHaveBeenCalled();
    });

    it('should throw RatingProviderUnavailableError, propagating retryable, when TMDB is unreachable', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      const promise = useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 5 });

      await expect(promise).rejects.toBeInstanceOf(RatingProviderUnavailableError);
      await expect(promise).rejects.toMatchObject({ code: 'RATING_PROVIDER_UNAVAILABLE', retryable: true });
    });
  });

  describe('movie target', () => {
    it('should sync via getMovieDetails (not getOrSyncShow) and upsert a movie rating', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({ userId: USER_ID, targetType: 'movie', tmdbId: MOVIE_TMDB_ID, score: 7 });

      expect(deps.getMovieDetails.execute).toHaveBeenCalledWith(MOVIE_TMDB_ID);
      expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
      expect(deps.ratingRepository.upsertForMovie).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, movieId: 'movie-1', score: 7 }),
      );
      expect(result.movieId).toBe('movie-1');
    });

    it('should throw RatingMediaNotFoundError when TMDB has no such movie', async () => {
      const deps = createDeps();
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'movie', tmdbId: 999999999, score: 5 }),
      ).rejects.toBeInstanceOf(RatingMediaNotFoundError);
    });

    it('should throw RatingProviderUnavailableError(retryable=false) for a non-retryable failure', async () => {
      const deps = createDeps();
      deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
      const useCase = createUseCase(deps);

      const promise = useCase.execute({ userId: USER_ID, targetType: 'movie', tmdbId: MOVIE_TMDB_ID, score: 5 });

      await expect(promise).rejects.toMatchObject({ retryable: false });
      expect(deps.ratingRepository.upsertForMovie).not.toHaveBeenCalled();
    });
  });

  describe('season target', () => {
    it('should sync the SHOW via getOrSyncShow(showTmdbId), then resolve the season by number, then upsert', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        userId: USER_ID,
        targetType: 'season',
        showTmdbId: SHOW_TMDB_ID,
        seasonNumber: 1,
        score: 8,
      });

      expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(SHOW_TMDB_ID);
      expect(deps.seasonReader.findByShowTmdbAndNumber).toHaveBeenCalledWith(SHOW_TMDB_ID, 1);
      expect(deps.ratingRepository.upsertForSeason).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, seasonId: 'season-1', score: 8 }),
      );
      expect(result.seasonId).toBe('season-1');
    });

    it('should throw RatingMediaNotFoundError and never call seasonReader when the SHOW itself is not found on TMDB', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'season', showTmdbId: 999999999, seasonNumber: 1, score: 5 }),
      ).rejects.toBeInstanceOf(RatingMediaNotFoundError);
      expect(deps.seasonReader.findByShowTmdbAndNumber).not.toHaveBeenCalled();
      expect(deps.ratingRepository.upsertForSeason).not.toHaveBeenCalled();
    });

    it('should throw RatingProviderUnavailableError when TMDB is unreachable while syncing the show', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'season', showTmdbId: SHOW_TMDB_ID, seasonNumber: 1, score: 5 }),
      ).rejects.toBeInstanceOf(RatingProviderUnavailableError);
    });

    it('should throw RatingTargetNotFoundError (DISTINCT from RatingMediaNotFoundError) when the show syncs but the season number does not exist', async () => {
      const deps = createDeps();
      deps.seasonReader.findByShowTmdbAndNumber.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ userId: USER_ID, targetType: 'season', showTmdbId: SHOW_TMDB_ID, seasonNumber: 99, score: 5 }),
      ).rejects.toBeInstanceOf(RatingTargetNotFoundError);
      expect(deps.ratingRepository.upsertForSeason).not.toHaveBeenCalled();
    });

    it('should accept season number 0 (specials)', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({ userId: USER_ID, targetType: 'season', showTmdbId: SHOW_TMDB_ID, seasonNumber: 0, score: 5 });

      expect(deps.seasonReader.findByShowTmdbAndNumber).toHaveBeenCalledWith(SHOW_TMDB_ID, 0);
    });
  });

  describe('episode target', () => {
    it('should sync the SHOW via getOrSyncShow(showTmdbId), then resolve the episode, then upsert', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        userId: USER_ID,
        targetType: 'episode',
        showTmdbId: SHOW_TMDB_ID,
        seasonNumber: 1,
        episodeNumber: 1,
        score: 10,
        comment: 'Perfect pilot.',
      });

      expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(SHOW_TMDB_ID);
      expect(deps.episodeReader.findByShowTmdbSeasonEpisode).toHaveBeenCalledWith(SHOW_TMDB_ID, 1, 1);
      expect(deps.ratingRepository.upsertForEpisode).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, episodeId: 'episode-1', score: 10, comment: 'Perfect pilot.' }),
      );
      expect(result.episodeId).toBe('episode-1');
    });

    it('should never call seasonReader directly for an episode target (episodeReader resolves the full tuple in one call)', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.execute({
        userId: USER_ID,
        targetType: 'episode',
        showTmdbId: SHOW_TMDB_ID,
        seasonNumber: 1,
        episodeNumber: 1,
        score: 10,
      });

      expect(deps.seasonReader.findByShowTmdbAndNumber).not.toHaveBeenCalled();
    });

    it('should throw RatingMediaNotFoundError when the SHOW itself is not found on TMDB', async () => {
      const deps = createDeps();
      deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({
          userId: USER_ID,
          targetType: 'episode',
          showTmdbId: 999999999,
          seasonNumber: 1,
          episodeNumber: 1,
          score: 5,
        }),
      ).rejects.toBeInstanceOf(RatingMediaNotFoundError);
      expect(deps.episodeReader.findByShowTmdbSeasonEpisode).not.toHaveBeenCalled();
    });

    it('should throw RatingTargetNotFoundError when the show syncs but that episode number does not exist', async () => {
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
          score: 5,
        }),
      ).rejects.toBeInstanceOf(RatingTargetNotFoundError);
      expect(deps.ratingRepository.upsertForEpisode).not.toHaveBeenCalled();
    });

    it('should throw RatingTargetNotFoundError when the show syncs but the SEASON number does not exist (episodeReader itself reports the miss)', async () => {
      const deps = createDeps();
      deps.episodeReader.findByShowTmdbSeasonEpisode.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({
          userId: USER_ID,
          targetType: 'episode',
          showTmdbId: SHOW_TMDB_ID,
          seasonNumber: 99,
          episodeNumber: 1,
          score: 5,
        }),
      ).rejects.toBeInstanceOf(RatingTargetNotFoundError);
    });
  });

  describe('idempotence — UPSERT semantics (executeDetailed reports created:boolean)', () => {
    it('should report created:true on first rating of a target', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const result = await useCase.executeDetailed({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9 });

      expect(result.created).toBe(true);
    });

    it('should report created:false and the SAME rating id on re-rating the same (user, target) with a different score', async () => {
      const deps = createDeps();
      deps.ratingRepository.upsertForShow.mockResolvedValue({
        record: buildRecord({ id: 'existing-rating', showId: 'show-1', score: 3 }),
        created: false,
      });
      const useCase = createUseCase(deps);

      const result = await useCase.executeDetailed({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 3 });

      expect(result.created).toBe(false);
      expect(result.record.id).toBe('existing-rating');
      expect(result.record.score).toBe(3);
    });

    it('should trust the repository\'s created flag verbatim — the use-case never pre-checks existence itself', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      await useCase.executeDetailed({ userId: USER_ID, targetType: 'movie', tmdbId: MOVIE_TMDB_ID, score: 5 });

      expect(deps.ratingRepository.upsertForMovie).toHaveBeenCalledTimes(1);
    });

    it('execute() (the simple form) returns just the record, matching executeDetailed().record', async () => {
      const deps = createDeps();
      const useCase = createUseCase(deps);

      const detailed = await useCase.executeDetailed({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9 });
      const simple = await useCase.execute({ userId: USER_ID, targetType: 'show', tmdbId: SHOW_TMDB_ID, score: 9 });

      expect(simple).toEqual(detailed.record);
    });
  });
});

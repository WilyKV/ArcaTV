import type { MovieFiche } from '@bingelog/shared';
import { describe, expect, it, jest } from '@jest/globals';

import type { GetMovieDetailsResult } from './get-movie-details.use-case.js';
import { GetMovieAggregateUseCase } from './get-movie-aggregate.use-case.js';

/**
 * Extracted from `CatalogController` (review M1/M3) — the movie counterpart
 * of get-show-aggregate.use-case.spec.ts. See that file's header note for the
 * full rationale; this mirrors it line-for-line for `GetMovieDetailsUseCase`
 * / `movieId` instead of `GetOrSyncShowUseCase` / `showId`.
 */

function buildMovie(): MovieFiche {
  return {
    tmdbId: 438631,
    imdbId: 'tt1160419',
    title: 'Dune',
    originalTitle: 'Dune',
    overview: 'Paul Atreides...',
    posterPath: '/poster.jpg',
    releaseDate: '2021-09-15',
    runtimeMinutes: 155,
  };
}

function createDeps() {
  const getMovieDetails = {
    execute: jest.fn(
      (_tmdbId: number): Promise<GetMovieDetailsResult> => Promise.resolve({ status: 'synced', movieId: 'movie-1' }),
    ),
  };
  const aggregateReader = {
    findShowAggregateById: jest.fn(() => Promise.resolve(null)),
    findMovieFicheById: jest.fn((_movieId: string): Promise<MovieFiche | null> => Promise.resolve(buildMovie())),
  };

  return { getMovieDetails, aggregateReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetMovieAggregateUseCase {
  return new GetMovieAggregateUseCase(deps);
}

describe('GetMovieAggregateUseCase', () => {
  it('should sync first, then read the fiche by the movieId the sync returned', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute(438631);

    expect(deps.getMovieDetails.execute).toHaveBeenCalledWith(438631);
    expect(deps.aggregateReader.findMovieFicheById).toHaveBeenCalledWith('movie-1');
    expect(result).toEqual({ status: 'found', movie: buildMovie() });
  });

  it('should never read the fiche when sync reports not_found', async () => {
    const deps = createDeps();
    deps.getMovieDetails.execute.mockResolvedValue({ status: 'not_found' });
    const useCase = createUseCase(deps);

    const result = await useCase.execute(999999999);

    expect(result).toEqual({ status: 'not_found' });
    expect(deps.aggregateReader.findMovieFicheById).not.toHaveBeenCalled();
  });

  it('should never read the fiche when sync reports a provider_error, and should propagate its retryable flag', async () => {
    const deps = createDeps();
    deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: false });
    const useCase = createUseCase(deps);

    const result = await useCase.execute(438631);

    expect(result).toEqual({ status: 'provider_error', retryable: false });
    expect(deps.aggregateReader.findMovieFicheById).not.toHaveBeenCalled();
  });

  it('should return not_found when sync reports synced but the fiche read then comes back null (defensive branch)', async () => {
    const deps = createDeps();
    deps.aggregateReader.findMovieFicheById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    const result = await useCase.execute(438631);

    expect(result).toEqual({ status: 'not_found' });
  });
});

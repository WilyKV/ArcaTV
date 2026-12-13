import { describe, expect, it, jest } from '@jest/globals';

import type { ShowAggregateRecord } from '../ports/catalog-aggregate-reader.port.js';
import type { GetOrSyncShowResult } from './get-or-sync-show.use-case.js';
import { GetShowAggregateUseCase } from './get-show-aggregate.use-case.js';

/**
 * Extracted from `CatalogController` (review M1/M3): this use-case owns the
 * sync-then-read choreography `GET /catalog/shows/:tmdbId` needs — call
 * `GetOrSyncShowUseCase`, then read the resulting aggregate by the `showId`
 * it returned, via `CatalogAggregateReaderPort`. Mirrors the mocking style of
 * get-or-sync-show.use-case.spec.ts / get-movie-details.use-case.spec.ts:
 * plain `jest.fn()` doubles satisfying each dependency's (structural)
 * interface, no NestJS DI involved.
 */

function buildAggregate(): ShowAggregateRecord {
  return {
    show: {
      tmdbId: 1399,
      tvdbId: null,
      imdbId: null,
      title: 'Game of Thrones',
      originalTitle: null,
      overview: null,
      posterPath: null,
      firstAirDate: null,
    },
    seasons: [],
  };
}

function createDeps() {
  const getOrSyncShow = {
    execute: jest.fn((_tmdbId: number): Promise<GetOrSyncShowResult> => Promise.resolve({ status: 'synced', showId: 'show-1' })),
  };
  const aggregateReader = {
    findShowAggregateById: jest.fn(
      (_showId: string): Promise<ShowAggregateRecord | null> => Promise.resolve(buildAggregate()),
    ),
    findMovieFicheById: jest.fn(() => Promise.resolve(null)),
  };

  return { getOrSyncShow, aggregateReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetShowAggregateUseCase {
  return new GetShowAggregateUseCase(deps);
}

describe('GetShowAggregateUseCase', () => {
  it('should sync first, then read the aggregate by the showId the sync returned', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute(1399);

    expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(1399);
    expect(deps.aggregateReader.findShowAggregateById).toHaveBeenCalledWith('show-1');
    expect(result).toEqual({ status: 'found', aggregate: buildAggregate() });
  });

  it('should never read the aggregate when sync reports not_found', async () => {
    const deps = createDeps();
    deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
    const useCase = createUseCase(deps);

    const result = await useCase.execute(999999999);

    expect(result).toEqual({ status: 'not_found' });
    expect(deps.aggregateReader.findShowAggregateById).not.toHaveBeenCalled();
  });

  it('should never read the aggregate when sync reports a provider_error, and should propagate its retryable flag', async () => {
    const deps = createDeps();
    deps.getOrSyncShow.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
    const useCase = createUseCase(deps);

    const result = await useCase.execute(1399);

    expect(result).toEqual({ status: 'provider_error', retryable: true });
    expect(deps.aggregateReader.findShowAggregateById).not.toHaveBeenCalled();
  });

  it('should return not_found when sync reports synced but the aggregate read then comes back null (defensive branch)', async () => {
    const deps = createDeps();
    deps.aggregateReader.findShowAggregateById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    const result = await useCase.execute(1399);

    expect(result).toEqual({ status: 'not_found' });
  });
});

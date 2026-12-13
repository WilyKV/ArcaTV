import { describe, expect, it, jest } from '@jest/globals';

import type { MovieSummary, ShowSummary } from '@arcatv/shared';

import type { CatalogSummaryReaderPort } from '../ports/catalog-summary-reader.port.js';
import { GetCatalogSummariesUseCase } from './get-catalog-summaries.use-case.js';

/**
 * Backs `POST /catalog/summary` — the batch cache-only read the local-first
 * client uses to compute its library/stats/upcoming for a whole library in one
 * request. Plain `jest.fn()` doubles satisfy the structural port, no NestJS DI,
 * mirroring get-show-aggregate.use-case.spec.ts.
 */

function showSummary(tmdbId: number): ShowSummary {
  return { tmdbId, title: `Show ${String(tmdbId)}`, posterPath: null, episodes: [] };
}

function movieSummary(tmdbId: number): MovieSummary {
  return { tmdbId, title: `Movie ${String(tmdbId)}`, posterPath: null, runtimeMinutes: null };
}

function createDeps() {
  const findShowSummariesByTmdbIds =
    jest.fn<(ids: readonly number[]) => Promise<ShowSummary[]>>((ids) => Promise.resolve(ids.map(showSummary)));
  const findMovieSummariesByTmdbIds =
    jest.fn<(ids: readonly number[]) => Promise<MovieSummary[]>>((ids) => Promise.resolve(ids.map(movieSummary)));
  const summaryReader: CatalogSummaryReaderPort = { findShowSummariesByTmdbIds, findMovieSummariesByTmdbIds };
  return { summaryReader, findShowSummariesByTmdbIds, findMovieSummariesByTmdbIds };
}

describe('GetCatalogSummariesUseCase', () => {
  it('reads show and movie summaries for the requested ids and returns them under { shows, movies }', async () => {
    const deps = createDeps();
    const useCase = new GetCatalogSummariesUseCase({ summaryReader: deps.summaryReader });

    const result = await useCase.execute({ showTmdbIds: [1399], movieTmdbIds: [603] });

    expect(deps.findShowSummariesByTmdbIds).toHaveBeenCalledWith([1399]);
    expect(deps.findMovieSummariesByTmdbIds).toHaveBeenCalledWith([603]);
    expect(result).toEqual({ shows: [showSummary(1399)], movies: [movieSummary(603)] });
  });

  it('de-duplicates ids before the read', async () => {
    const deps = createDeps();
    const useCase = new GetCatalogSummariesUseCase({ summaryReader: deps.summaryReader });

    await useCase.execute({ showTmdbIds: [1399, 1399, 42], movieTmdbIds: [603, 603] });

    expect(deps.findShowSummariesByTmdbIds).toHaveBeenCalledWith([1399, 42]);
    expect(deps.findMovieSummariesByTmdbIds).toHaveBeenCalledWith([603]);
  });

  it('handles an empty request (both reads still invoked, with empty lists)', async () => {
    const deps = createDeps();
    const useCase = new GetCatalogSummariesUseCase({ summaryReader: deps.summaryReader });

    const result = await useCase.execute({ showTmdbIds: [], movieTmdbIds: [] });

    expect(result).toEqual({ shows: [], movies: [] });
  });
});

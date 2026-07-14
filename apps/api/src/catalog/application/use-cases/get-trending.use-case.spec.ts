import { describe, expect, it, jest } from '@jest/globals';

import type { MediaSearchResult } from '@arcatv/shared';

import { GetTrendingUseCase } from './get-trending.use-case.js';

function hit(tmdbId: number, mediaType: 'SHOW' | 'MOVIE'): MediaSearchResult {
  return { tmdbId, title: `Title ${String(tmdbId)}`, originalTitle: null, year: 2024, posterPath: null, mediaType };
}

describe('GetTrendingUseCase', () => {
  it('wraps the provider feed under { results }', async () => {
    const results = [hit(1399, 'SHOW'), hit(603, 'MOVIE')];
    const getTrending = jest.fn<() => Promise<MediaSearchResult[]>>(() => Promise.resolve(results));
    const useCase = new GetTrendingUseCase({ tmdbProvider: { getTrending } });

    await expect(useCase.execute()).resolves.toEqual({ results });
    expect(getTrending).toHaveBeenCalledTimes(1);
  });

  it('propagates a provider failure (throws)', async () => {
    const getTrending = jest.fn<() => Promise<MediaSearchResult[]>>(() => Promise.reject(new Error('tmdb down')));
    const useCase = new GetTrendingUseCase({ tmdbProvider: { getTrending } });

    await expect(useCase.execute()).rejects.toThrow('tmdb down');
  });
});

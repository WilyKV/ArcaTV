import { describe, expect, it, jest } from '@jest/globals';

import type { MediaSearchResult } from '@arcatv/shared';

import type { CatalogMediaType } from '../ports/catalog-media-type.js';
import { GetRecommendationsUseCase } from './get-recommendations.use-case.js';

function hit(tmdbId: number, mediaType: 'SHOW' | 'MOVIE'): MediaSearchResult {
  return { tmdbId, title: `Title ${String(tmdbId)}`, originalTitle: null, year: 2024, posterPath: null, mediaType };
}

describe('GetRecommendationsUseCase', () => {
  it('passes the seed through to the provider and wraps the result under { results }', async () => {
    const results = [hit(1400, 'SHOW')];
    const getRecommendations =
      jest.fn<(q: { mediaType: CatalogMediaType; tmdbId: number }) => Promise<MediaSearchResult[]>>(() =>
        Promise.resolve(results),
      );
    const useCase = new GetRecommendationsUseCase({ tmdbProvider: { getRecommendations } });

    await expect(useCase.execute({ mediaType: 'SHOW', tmdbId: 1399 })).resolves.toEqual({ results });
    expect(getRecommendations).toHaveBeenCalledWith({ mediaType: 'SHOW', tmdbId: 1399 });
  });

  it('propagates a provider failure (throws)', async () => {
    const getRecommendations =
      jest.fn<(q: { mediaType: CatalogMediaType; tmdbId: number }) => Promise<MediaSearchResult[]>>(() =>
        Promise.reject(new Error('tmdb down')),
      );
    const useCase = new GetRecommendationsUseCase({ tmdbProvider: { getRecommendations } });

    await expect(useCase.execute({ mediaType: 'MOVIE', tmdbId: 603 })).rejects.toThrow('tmdb down');
  });
});

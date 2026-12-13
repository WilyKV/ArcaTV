import { describe, expect, it, jest } from '@jest/globals';

import type { CatalogMediaType } from '../ports/catalog-media-type.js';
import type { CachedOverviewRecord } from '../ports/catalog-overview-cache.port.js';
import { GetLocalizedOverviewUseCase } from './get-localized-overview.use-case.js';

const TTL = 30 * 24 * 60 * 60 * 1000;
const NOW = new Date('2026-07-14T12:00:00.000Z');

function createDeps() {
  const findOverview =
    jest.fn<(m: CatalogMediaType, id: number, lang: string) => Promise<CachedOverviewRecord | null>>(() =>
      Promise.resolve(null),
    );
  const upsertOverview =
    jest.fn<(m: CatalogMediaType, id: number, lang: string, o: string | null, at: Date) => Promise<void>>(() =>
      Promise.resolve(),
    );
  const getMediaOverview =
    jest.fn<(m: CatalogMediaType, id: number, lang: string) => Promise<string | null>>(() =>
      Promise.resolve('Synopsis en français'),
    );
  return {
    deps: {
      cache: { findOverview, upsertOverview },
      provider: { getMediaOverview },
      clock: { now: () => NOW },
      freshnessTtlMs: TTL,
    },
    findOverview,
    upsertOverview,
    getMediaOverview,
  };
}

describe('GetLocalizedOverviewUseCase', () => {
  it('returns a fresh cached overview without hitting the provider', async () => {
    const { deps, getMediaOverview } = createDeps();
    deps.cache.findOverview = jest.fn(() =>
      Promise.resolve({ overview: 'Cached FR', syncedAt: new Date(NOW.getTime() - 1000) }),
    );
    const useCase = new GetLocalizedOverviewUseCase(deps);

    await expect(useCase.execute({ mediaType: 'SHOW', tmdbId: 1399, language: 'fr' })).resolves.toBe('Cached FR');
    expect(getMediaOverview).not.toHaveBeenCalled();
  });

  it('fetches + caches on a miss', async () => {
    const { deps, upsertOverview, getMediaOverview } = createDeps();
    const useCase = new GetLocalizedOverviewUseCase(deps);

    const result = await useCase.execute({ mediaType: 'SHOW', tmdbId: 1399, language: 'fr' });

    expect(result).toBe('Synopsis en français');
    expect(getMediaOverview).toHaveBeenCalledWith('SHOW', 1399, 'fr');
    expect(upsertOverview).toHaveBeenCalledWith('SHOW', 1399, 'fr', 'Synopsis en français', NOW);
  });

  it('re-fetches when the cached row is stale (older than the TTL)', async () => {
    const { deps, getMediaOverview } = createDeps();
    deps.cache.findOverview = jest.fn(() =>
      Promise.resolve({ overview: 'Old FR', syncedAt: new Date(NOW.getTime() - TTL - 1) }),
    );
    const useCase = new GetLocalizedOverviewUseCase(deps);

    await useCase.execute({ mediaType: 'MOVIE', tmdbId: 603, language: 'fr' });

    expect(getMediaOverview).toHaveBeenCalledTimes(1);
  });

  it('falls back to a stale cached value on provider failure (never throws)', async () => {
    const { deps } = createDeps();
    deps.cache.findOverview = jest.fn(() =>
      Promise.resolve({ overview: 'Stale FR', syncedAt: new Date(NOW.getTime() - TTL - 1) }),
    );
    deps.provider.getMediaOverview = jest.fn(() => Promise.reject(new Error('tmdb down')));
    const useCase = new GetLocalizedOverviewUseCase(deps);

    await expect(useCase.execute({ mediaType: 'SHOW', tmdbId: 1399, language: 'fr' })).resolves.toBe('Stale FR');
  });

  it('returns null on provider failure with no cache (caller falls back to base)', async () => {
    const { deps } = createDeps();
    deps.provider.getMediaOverview = jest.fn(() => Promise.reject(new Error('tmdb down')));
    const useCase = new GetLocalizedOverviewUseCase(deps);

    await expect(useCase.execute({ mediaType: 'SHOW', tmdbId: 1399, language: 'fr' })).resolves.toBeNull();
  });
});

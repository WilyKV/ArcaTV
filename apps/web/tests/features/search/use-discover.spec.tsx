/**
 * useTrending / useRecommendations — the Explore page's discovery hooks.
 * Mocks the catalog API and the favorites facade; asserts trending pass-through
 * and the recommendation seeding/merge/dedupe logic.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MediaType, type CatalogDiscoverResponse, type ListFavoritesResponse, type MediaSearchResult } from '@arcatv/shared';

const catalogMocks = vi.hoisted(() => ({
  getTrending: vi.fn<() => Promise<CatalogDiscoverResponse>>(),
  getRecommendations: vi.fn<(mediaType: 'show' | 'movie', tmdbId: number) => Promise<CatalogDiscoverResponse>>(),
}));
const favoritesMocks = vi.hoisted(() => ({
  listFavorites: vi.fn<() => Promise<ListFavoritesResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogMocks);
vi.mock('../../../src/lib/api/endpoints/favorites.storage.js', () => favoritesMocks);

import { useRecommendations, useTrending } from '../../../src/features/search/hooks/use-discover.js';

function hit(tmdbId: number, mediaType: MediaType = MediaType.SHOW): MediaSearchResult {
  return { tmdbId, title: `Title ${String(tmdbId)}`, originalTitle: null, year: 2024, posterPath: null, mediaType };
}

function favorites(items: ListFavoritesResponse['items']): ListFavoritesResponse {
  return { items };
}

function favorite(tmdbId: number, mediaType: 'show' | 'movie' = 'show'): ListFavoritesResponse['items'][number] {
  return {
    id: `fav-${String(tmdbId)}`,
    mediaType,
    tmdbId,
    title: `Fav ${String(tmdbId)}`,
    posterPath: null,
    createdAt: new Date().toISOString(),
  };
}

function wrapper(): ({ children }: { children: ReactNode }) => JSX.Element {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('useTrending', () => {
  afterEach(() => vi.clearAllMocks());

  it('returns the trending feed', async () => {
    catalogMocks.getTrending.mockResolvedValue({ results: [hit(1399)] });

    const { result } = renderHook(() => useTrending(), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.data?.results).toHaveLength(1));
    expect(result.current.data?.results[0]?.tmdbId).toBe(1399);
  });
});

describe('useRecommendations', () => {
  afterEach(() => vi.clearAllMocks());

  it('returns an empty list (and calls no recommendations) when there are no favorites', async () => {
    favoritesMocks.listFavorites.mockResolvedValue(favorites([]));

    const { result } = renderHook(() => useRecommendations(), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.results).toEqual([]);
    expect(catalogMocks.getRecommendations).not.toHaveBeenCalled();
  });

  it('seeds from favorites, merges, drops duplicates and titles already favorited', async () => {
    favoritesMocks.listFavorites.mockResolvedValue(favorites([favorite(1399, 'show'), favorite(603, 'movie')]));
    catalogMocks.getRecommendations.mockImplementation((mediaType) =>
      mediaType === 'show'
        ? Promise.resolve({ results: [hit(1400), hit(1401), hit(603, MediaType.SHOW)] })
        : Promise.resolve({ results: [hit(1400), hit(700, MediaType.MOVIE), hit(603, MediaType.MOVIE)] }),
    );

    const { result } = renderHook(() => useRecommendations(), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const ids = result.current.data?.results.map((r) => `${r.mediaType}:${String(r.tmdbId)}`) ?? [];
    // 603/movie is a seed → excluded; SHOW:1400 appears once (deduped); MOVIE:603 kept (different media type from the show seed's... it's the movie seed → excluded).
    expect(ids).toContain('SHOW:1400');
    expect(ids).toContain('SHOW:1401');
    expect(ids).toContain('SHOW:603');
    expect(ids).toContain('MOVIE:700');
    expect(ids).not.toContain('MOVIE:603'); // movie seed itself, excluded
    // No duplicate SHOW:1400 even though both seeds recommended a 1400.
    expect(ids.filter((id) => id === 'SHOW:1400')).toHaveLength(1);
  });

  it('tolerates a failing seed without failing the whole row', async () => {
    favoritesMocks.listFavorites.mockResolvedValue(favorites([favorite(1399, 'show'), favorite(603, 'movie')]));
    catalogMocks.getRecommendations.mockImplementation((mediaType) =>
      mediaType === 'show'
        ? Promise.reject(new Error('tmdb down'))
        : Promise.resolve({ results: [hit(700, MediaType.MOVIE)] }),
    );

    const { result } = renderHook(() => useRecommendations(), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.results.map((r) => r.tmdbId)).toEqual([700]);
  });
});

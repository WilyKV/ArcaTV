/**
 * RED phase — Local-First storage, favorites strategy (browser side).
 *
 * Production code under test does not exist yet:
 *   - src/lib/storage/local/favorites-local-store.ts
 *     (listLocalFavorites, addLocalFavorite, removeLocalFavorite)
 *
 * This is the `'local'` counterpart of the existing cloud favorites.api: for a
 * free (non-cloudEnabled) user, favorites live in the browser's localStorage,
 * namespaced per userId so a shared browser never leaks one account's library
 * into another. Because the wire `FavoriteResponse` is enriched with the
 * catalog title/posterPath (which the caller only knows as {tmdbId, mediaType}),
 * the local `add` resolves those from the catalog API at write time — the same
 * enrichment the server does via a Prisma include on the cloud path.
 *
 * Mocking strategy: mock `catalog.api` (getShow/getMovie) so no network is
 * touched; localStorage is the real jsdom implementation, cleared per test.
 */
import type { MovieAggregate, ShowAggregate } from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const catalogApiMocks = vi.hoisted(() => ({
  getShow: vi.fn<(tmdbId: number) => Promise<ShowAggregate>>(),
  getMovie: vi.fn<(tmdbId: number) => Promise<MovieAggregate>>(),
}));

vi.mock('../../../src/lib/api/endpoints/catalog.api.js', () => catalogApiMocks);

import {
  addLocalFavorite,
  listLocalFavorites,
  removeLocalFavorite,
} from '../../../src/lib/storage/local/favorites-local-store.js';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function showAggregate(tmdbId: number, title: string, posterPath: string | null): ShowAggregate {
  return {
    show: {
      tmdbId,
      tvdbId: null,
      imdbId: null,
      title,
      originalTitle: null,
      overview: null,
      posterPath,
      firstAirDate: null,
    },
    seasons: [],
  };
}

function movieAggregate(tmdbId: number, title: string, posterPath: string | null): MovieAggregate {
  return {
    movie: {
      tmdbId,
      imdbId: null,
      title,
      originalTitle: null,
      overview: null,
      posterPath,
      releaseDate: null,
      runtimeMinutes: null,
    },
  };
}

describe('favorites-local-store', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('returns an empty list for a user with no stored favorites', async () => {
    await expect(listLocalFavorites(USER_A)).resolves.toEqual({ items: [] });
  });

  it('adds a show favorite enriched from the catalog and lists it back', async () => {
    catalogApiMocks.getShow.mockResolvedValue(showAggregate(1399, 'Game of Thrones', '/got.jpg'));

    const added = await addLocalFavorite(USER_A, { tmdbId: 1399, mediaType: 'show' });

    expect(added).toMatchObject({
      mediaType: 'show',
      tmdbId: 1399,
      title: 'Game of Thrones',
      posterPath: '/got.jpg',
    });
    expect(added.id).toEqual(expect.any(String));
    expect(added.createdAt).toEqual(expect.any(String));
    expect(catalogApiMocks.getShow).toHaveBeenCalledWith(1399);

    const list = await listLocalFavorites(USER_A);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toEqual(added);
  });

  it('adds a movie favorite enriched via getMovie', async () => {
    catalogApiMocks.getMovie.mockResolvedValue(movieAggregate(603, 'The Matrix', null));

    const added = await addLocalFavorite(USER_A, { tmdbId: 603, mediaType: 'movie' });

    expect(added).toMatchObject({ mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null });
    expect(catalogApiMocks.getMovie).toHaveBeenCalledWith(603);
    expect(catalogApiMocks.getShow).not.toHaveBeenCalled();
  });

  it('is idempotent: re-adding the same (mediaType, tmdbId) returns the existing favorite without duplicating', async () => {
    catalogApiMocks.getShow.mockResolvedValue(showAggregate(1399, 'Game of Thrones', '/got.jpg'));

    const first = await addLocalFavorite(USER_A, { tmdbId: 1399, mediaType: 'show' });
    const second = await addLocalFavorite(USER_A, { tmdbId: 1399, mediaType: 'show' });

    expect(second).toEqual(first);
    const list = await listLocalFavorites(USER_A);
    expect(list.items).toHaveLength(1);
    // Enrichment only happened once — the second call short-circuited.
    expect(catalogApiMocks.getShow).toHaveBeenCalledTimes(1);
  });

  it('distinguishes a show and a movie sharing the same tmdbId', async () => {
    catalogApiMocks.getShow.mockResolvedValue(showAggregate(42, 'Show 42', null));
    catalogApiMocks.getMovie.mockResolvedValue(movieAggregate(42, 'Movie 42', null));

    await addLocalFavorite(USER_A, { tmdbId: 42, mediaType: 'show' });
    await addLocalFavorite(USER_A, { tmdbId: 42, mediaType: 'movie' });

    const list = await listLocalFavorites(USER_A);
    expect(list.items).toHaveLength(2);
  });

  it('removes a favorite by id', async () => {
    catalogApiMocks.getShow.mockResolvedValue(showAggregate(1399, 'Game of Thrones', '/got.jpg'));
    const added = await addLocalFavorite(USER_A, { tmdbId: 1399, mediaType: 'show' });

    await removeLocalFavorite(USER_A, added.id);

    await expect(listLocalFavorites(USER_A)).resolves.toEqual({ items: [] });
  });

  it('removing an unknown id is a no-op (idempotent delete)', async () => {
    await expect(removeLocalFavorite(USER_A, 'does-not-exist')).resolves.toBeUndefined();
  });

  it('namespaces favorites per user: user B never sees user A favorites', async () => {
    catalogApiMocks.getShow.mockResolvedValue(showAggregate(1399, 'Game of Thrones', '/got.jpg'));
    await addLocalFavorite(USER_A, { tmdbId: 1399, mediaType: 'show' });

    await expect(listLocalFavorites(USER_B)).resolves.toEqual({ items: [] });
  });
});

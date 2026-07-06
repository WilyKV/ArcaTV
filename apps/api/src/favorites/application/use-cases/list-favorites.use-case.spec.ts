import { describe, expect, it, jest } from '@jest/globals';

import { ListFavoritesUseCase } from './list-favorites.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/favorites`. `userId` is threaded straight through to the
 * repository on EVERY call — there is no code path that reads another user's
 * rows (apps/api/test/favorites-isolation.e2e-spec.ts additionally locks this
 * in at the HTTP layer, against a real Postgres).
 *
 * Deliberately UNPAGINATED (contrast with tracking's `ListLibraryUseCase` /
 * lists' `GetListUseCase`): favorites is the "simple" module — a bounded,
 * small-cardinality personal set, not a paginated feed.
 *
 * Expected contract:
 *
 *   interface FavoriteRow {
 *     favoriteId: string;
 *     mediaType: 'show' | 'movie';
 *     tmdbId: number;
 *     title: string;
 *     posterPath: string | null;
 *     createdAt: Date;
 *   }
 *
 *   interface ListFavoritesReaderPort {
 *     // MUST scope by userId AND apply a stable `ORDER BY created_at DESC,
 *     // id ASC` sort itself — this use-case trusts the reader's own
 *     // ordering verbatim, it never re-sorts `items` itself (mirrors
 *     // ListLibraryUseCase's contract for `ListLibraryReaderPort`).
 *     findAll(userId: string): Promise<FavoriteRow[]>;
 *   }
 *
 *   class ListFavoritesUseCase {
 *     constructor(deps: { favoritesReader: ListFavoritesReaderPort });
 *     execute(input: { userId: string }): Promise<{ items: FavoriteItem[] }>; // packages/shared's FavoriteResponse[]
 *   }
 * ============================================================================
 */

interface FavoriteRow {
  favoriteId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  createdAt: Date;
}

const USER_ID = 'user-1';
const OLDER = new Date('2026-07-01T12:00:00.000Z');
const NEWER = new Date('2026-07-05T12:00:00.000Z');

function showRow(overrides: Partial<FavoriteRow> = {}): FavoriteRow {
  return {
    favoriteId: 'favorite-show',
    mediaType: 'show',
    tmdbId: 1399,
    title: 'Game of Thrones',
    posterPath: '/poster.jpg',
    createdAt: NEWER,
    ...overrides,
  };
}

function movieRow(overrides: Partial<FavoriteRow> = {}): FavoriteRow {
  return {
    favoriteId: 'favorite-movie',
    mediaType: 'movie',
    tmdbId: 438631,
    title: 'Dune',
    posterPath: null,
    createdAt: OLDER,
    ...overrides,
  };
}

function createDeps() {
  const favoritesReader = {
    findAll: jest.fn((_userId: string): Promise<FavoriteRow[]> => Promise.resolve([showRow(), movieRow()])),
  };

  return { favoritesReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ListFavoritesUseCase {
  return new ListFavoritesUseCase(deps);
}

describe('ListFavoritesUseCase', () => {
  it('should scope the query strictly to the calling userId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID });

    expect(deps.favoritesReader.findAll).toHaveBeenCalledWith(USER_ID);
  });

  it('should return an empty list (no error) for a user with no favorites yet', async () => {
    const deps = createDeps();
    deps.favoritesReader.findAll.mockResolvedValue([]);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result).toEqual({ items: [] });
  });

  it("should preserve the reader's row order verbatim (createdAt DESC is the reader's responsibility, this use-case never re-sorts)", async () => {
    const deps = createDeps();
    const rows = [showRow({ favoriteId: 'c' }), showRow({ favoriteId: 'a' }), showRow({ favoriteId: 'b' })];
    deps.favoritesReader.findAll.mockResolvedValue(rows);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result.items.map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('should map a show row into the enriched response shape', async () => {
    const deps = createDeps();
    deps.favoritesReader.findAll.mockResolvedValue([showRow()]);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result.items[0]).toEqual({
      id: 'favorite-show',
      mediaType: 'show',
      tmdbId: 1399,
      title: 'Game of Thrones',
      posterPath: '/poster.jpg',
      createdAt: showRow().createdAt,
    });
  });

  it('should map a movie row (nullable posterPath) into the enriched response shape', async () => {
    const deps = createDeps();
    deps.favoritesReader.findAll.mockResolvedValue([movieRow()]);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID });

    expect(result.items[0]).toMatchObject({ mediaType: 'movie', tmdbId: 438631, posterPath: null });
  });
});

import { describe, expect, it, jest } from '@jest/globals';

import { ListMediaNotFoundError, ListNotFoundError, ListProviderUnavailableError } from '../../domain/errors.js';
import { AddListItemUseCase } from './add-list-item.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `POST /api/v1/lists/:listId/items`. `userId` ALWAYS comes from
 * `@CurrentUser()`; ownership of the LIST is checked first (assertOwnedList
 * — 404, never 403) before any catalog sync happens.
 *
 * Expected contract:
 *
 *   interface ListRecord { id: string; userId: string; ... }
 *   interface ListItemRecord {
 *     id: string; listId: string; showId: string | null; movieId: string | null;
 *     position: number; addedAt: Date;
 *   }
 *
 *   interface AddListItemListPort { findById(listId: string, userId: string): Promise<ListRecord | null>; }
 *
 *   // IDEMPOTENCE (ADR-0010, "catch P2002" pattern — same as
 *   // AddFavoriteRepositoryPort): attempts an INSERT unconditionally
 *   // (position assigned as "current max position in this list + 1", or 0
 *   // for the first item), catches a UNIQUE violation on
 *   // (listId, showId)/(listId, movieId), and falls back to `findUnique`
 *   // for the pre-existing row — reporting `created: false` and its
 *   // ORIGINAL position UNCHANGED (a re-add never moves an item).
 *   interface AddListItemRepositoryPort {
 *     create(input: {
 *       listId: string;
 *       showId?: string;
 *       movieId?: string;
 *     }): Promise<{ record: ListItemRecord; created: boolean }>;
 *   }
 *
 *   interface GetOrSyncShowPort { execute(tmdbId: number): Promise<GetOrSyncShowResult>; }
 *   interface GetMovieDetailsPort { execute(tmdbId: number): Promise<GetMovieDetailsResult>; }
 *
 *   class AddListItemUseCase {
 *     constructor(deps: {
 *       listRepository: AddListItemListPort;
 *       listItemRepository: AddListItemRepositoryPort;
 *       getOrSyncShow: GetOrSyncShowPort;
 *       getMovieDetails: GetMovieDetailsPort;
 *     });
 *     execute(input: {
 *       userId: string; listId: string; tmdbId: number; mediaType: 'show' | 'movie';
 *     }): Promise<ListItemRecord>;
 *   }
 * ============================================================================
 */

interface ListRecord {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface ListItemRecord {
  id: string;
  listId: string;
  showId: string | null;
  movieId: string | null;
  position: number;
  addedAt: Date;
}

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';
const LIST_ID = 'list-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildList(overrides: Partial<ListRecord> = {}): ListRecord {
  return {
    id: LIST_ID,
    userId: OWNER_ID,
    name: 'Feel-Good Shows',
    description: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function buildItem(overrides: Partial<ListItemRecord> = {}): ListItemRecord {
  return {
    id: 'item-1',
    listId: LIST_ID,
    showId: 'show-1',
    movieId: null,
    position: 0,
    addedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const listRepository = {
    findById: jest.fn(
      (_listId: string, _userId: string): Promise<ListRecord | null> => Promise.resolve(buildList()),
    ),
  };
  const listItemRepository = {
    create: jest.fn(
      (input: {
        listId: string;
        showId?: string;
        movieId?: string;
      }): Promise<{ record: ListItemRecord; created: boolean }> =>
        Promise.resolve({
          record: buildItem({ listId: input.listId, showId: input.showId ?? null, movieId: input.movieId ?? null }),
          created: true,
        }),
    ),
  };
  const getOrSyncShow = {
    execute: jest.fn(
      (
        _tmdbId: number,
      ): Promise<{ status: 'synced'; showId: string } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean }> =>
        Promise.resolve({ status: 'synced', showId: 'show-1' }),
    ),
  };
  const getMovieDetails = {
    execute: jest.fn(
      (
        _tmdbId: number,
      ): Promise<
        { status: 'synced'; movieId: string } | { status: 'not_found' } | { status: 'provider_error'; retryable: boolean }
      > => Promise.resolve({ status: 'synced', movieId: 'movie-1' }),
    ),
  };

  return { listRepository, listItemRepository, getOrSyncShow, getMovieDetails };
}

function createUseCase(deps: ReturnType<typeof createDeps>): AddListItemUseCase {
  return new AddListItemUseCase(deps);
}

describe('AddListItemUseCase', () => {
  it('should sync a show via getOrSyncShow, then create an item scoped to listId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: OWNER_ID, listId: LIST_ID, tmdbId: 1399, mediaType: 'show' });

    expect(deps.listRepository.findById).toHaveBeenCalledWith(LIST_ID, OWNER_ID);
    expect(deps.getOrSyncShow.execute).toHaveBeenCalledWith(1399);
    expect(deps.listItemRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ listId: LIST_ID, showId: 'show-1' }),
    );
    expect(result.showId).toBe('show-1');
  });

  it('should sync a movie via getMovieDetails (not getOrSyncShow)', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: OWNER_ID, listId: LIST_ID, tmdbId: 438631, mediaType: 'movie' });

    expect(deps.getMovieDetails.execute).toHaveBeenCalledWith(438631);
    expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
    expect(result.movieId).toBe('movie-1');
  });

  it('should throw ListNotFoundError when the list does not exist, and never sync/create', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_ID, tmdbId: 1399, mediaType: 'show' }),
    ).rejects.toBeInstanceOf(ListNotFoundError);
    expect(deps.getOrSyncShow.execute).not.toHaveBeenCalled();
    expect(deps.listItemRepository.create).not.toHaveBeenCalled();
  });

  it('should throw ListNotFoundError (never 403) when the list belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(buildList({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_ID, tmdbId: 1399, mediaType: 'show' }),
    ).rejects.toBeInstanceOf(ListNotFoundError);
    expect(deps.listItemRepository.create).not.toHaveBeenCalled();
  });

  it('should throw ListMediaNotFoundError when the catalog reports not_found, and never touch listItemRepository', async () => {
    const deps = createDeps();
    deps.getOrSyncShow.execute.mockResolvedValue({ status: 'not_found' });
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_ID, tmdbId: 999999999, mediaType: 'show' }),
    ).rejects.toBeInstanceOf(ListMediaNotFoundError);
    expect(deps.listItemRepository.create).not.toHaveBeenCalled();
  });

  it('should throw ListProviderUnavailableError, propagating retryable, when the catalog reports provider_error', async () => {
    const deps = createDeps();
    deps.getMovieDetails.execute.mockResolvedValue({ status: 'provider_error', retryable: true });
    const useCase = createUseCase(deps);

    const result = useCase.execute({ userId: OWNER_ID, listId: LIST_ID, tmdbId: 438631, mediaType: 'movie' });

    await expect(result).rejects.toBeInstanceOf(ListProviderUnavailableError);
    await expect(result).rejects.toMatchObject({ code: 'TMDB_UNAVAILABLE', retryable: true });
  });

  it('re-adding an already-present item is idempotent: the repository reports created=false and this use-case surfaces it without erroring', async () => {
    const deps = createDeps();
    deps.listItemRepository.create.mockResolvedValue({ record: buildItem({ position: 0 }), created: false });
    const useCase = createUseCase(deps);

    const result = await useCase.executeDetailed({
      userId: OWNER_ID,
      listId: LIST_ID,
      tmdbId: 1399,
      mediaType: 'show',
    });

    expect(result.created).toBe(false);
  });
});

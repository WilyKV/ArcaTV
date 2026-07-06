import { describe, expect, it, jest } from '@jest/globals';

import { ListNotFoundError } from '../../domain/errors.js';
import { GetListUseCase } from './get-list.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/lists/:listId` — one list's full detail, with its items
 * sorted by `position` ASCENDING (0..n-1).
 *
 * CRITICAL, DELIBERATE ASYMMETRY vs. `AddListItemUseCase`: this use case is
 * READ-ONLY. It NEVER calls `GetOrSyncShowUseCase`/`GetMovieDetailsUseCase`
 * — it enriches strictly from whatever show/movie metadata is ALREADY cached
 * locally (a direct Prisma `include`, same as `PrismaTrackingRepository
 * .findLibraryPage` and `favorites`' own enrichment — there is no separate
 * "CatalogSummary" type in this codebase). Every item's title/posterPath was
 * already synced at ADD time; a GET must never trigger an unbounded number of
 * TMDB calls just because a client is browsing their list.
 *
 * Expected contract:
 *
 *   interface ListRecord {
 *     id: string; userId: string; name: string; description: string | null;
 *     createdAt: Date; updatedAt: Date;
 *   }
 *
 *   interface ListItemRow {
 *     itemId: string;
 *     mediaType: 'show' | 'movie';
 *     tmdbId: number;
 *     title: string;
 *     posterPath: string | null;
 *     position: number;
 *     addedAt: Date;
 *   }
 *
 *   interface GetListRepositoryPort {
 *     findById(listId: string, userId: string): Promise<ListRecord | null>;
 *   }
 *
 *   interface GetListItemsReaderPort {
 *     // MUST scope by listId and apply `ORDER BY position ASC` itself — this
 *     // use-case trusts the reader's own ordering verbatim.
 *     findAllForList(listId: string): Promise<ListItemRow[]>;
 *   }
 *
 *   class GetListUseCase {
 *     constructor(deps: { listRepository: GetListRepositoryPort; listItemsReader: GetListItemsReaderPort });
 *     execute(input: { userId: string; listId: string }): Promise<{ list: ListRecord; items: ListItemRow[] }>;
 *   }
 *
 * Ownership: "doesn't exist" and "belongs to someone else" both throw
 * `ListNotFoundError` (404), never a 403.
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

interface ListItemRow {
  itemId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  position: number;
  addedAt: Date;
}

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildList(overrides: Partial<ListRecord> = {}): ListRecord {
  return {
    id: 'list-1',
    userId: OWNER_ID,
    name: 'Feel-Good Shows',
    description: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function itemRow(overrides: Partial<ListItemRow> = {}): ListItemRow {
  return {
    itemId: 'item-1',
    mediaType: 'show',
    tmdbId: 1399,
    title: 'Game of Thrones',
    posterPath: '/poster.jpg',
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
  const listItemsReader = {
    findAllForList: jest.fn((_listId: string): Promise<ListItemRow[]> => Promise.resolve([itemRow()])),
  };

  return { listRepository, listItemsReader };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetListUseCase {
  return new GetListUseCase(deps);
}

describe('GetListUseCase', () => {
  it('should return the list and its items when the list belongs to the caller', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: OWNER_ID, listId: 'list-1' });

    expect(result.list.id).toBe('list-1');
    expect(result.items).toHaveLength(1);
  });

  it("should preserve the reader's item order verbatim (position ASC is the reader's responsibility)", async () => {
    const deps = createDeps();
    const rows = [itemRow({ itemId: 'a', position: 0 }), itemRow({ itemId: 'b', position: 1 })];
    deps.listItemsReader.findAllForList.mockResolvedValue(rows);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: OWNER_ID, listId: 'list-1' });

    expect(result.items.map((item) => item.itemId)).toEqual(['a', 'b']);
  });

  it('should return an empty items array for a list with no items yet', async () => {
    const deps = createDeps();
    deps.listItemsReader.findAllForList.mockResolvedValue([]);
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: OWNER_ID, listId: 'list-1' });

    expect(result.items).toEqual([]);
  });

  it('should throw ListNotFoundError when no such list exists, and never query items', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, listId: 'missing' })).rejects.toBeInstanceOf(
      ListNotFoundError,
    );
    expect(deps.listItemsReader.findAllForList).not.toHaveBeenCalled();
  });

  it('should throw ListNotFoundError (never 403) when the list belongs to a DIFFERENT user, and never query items', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(buildList({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, listId: 'list-1' })).rejects.toBeInstanceOf(
      ListNotFoundError,
    );
    expect(deps.listItemsReader.findAllForList).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, jest } from '@jest/globals';

import { DuplicateListNameError, ListNotFoundError } from '../../domain/errors.js';
import { RenameListUseCase } from './rename-list.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `PATCH /api/v1/lists/:listId`.
 *
 * Expected contract:
 *
 *   interface ListRecord {
 *     id: string; userId: string; name: string; description: string | null;
 *     createdAt: Date; updatedAt: Date;
 *   }
 *
 *   interface RenameListRepositoryPort {
 *     findById(listId: string, userId: string): Promise<ListRecord | null>;
 *     // MUST be able to exclude the list being renamed from the collision
 *     // check (renaming a list to its OWN current name — e.g. only editing
 *     // description — must never 409 against itself).
 *     findByUserAndNameCaseInsensitive(
 *       userId: string,
 *       name: string,
 *       excludeListId?: string,
 *     ): Promise<ListRecord | null>;
 *     update(listId: string, input: { name: string; description?: string }): Promise<ListRecord>;
 *   }
 *
 *   // perf (review point 3): a lightweight count, not a full item load.
 *   interface RenameListItemsCounterPort {
 *     countForList(listId: string): Promise<number>;
 *   }
 *
 *   class RenameListUseCase {
 *     constructor(deps: { listRepository: RenameListRepositoryPort; listItemsCounter: RenameListItemsCounterPort });
 *     execute(input: {
 *       userId: string;
 *       listId: string;
 *       name: string;
 *       description?: string;
 *     }): Promise<ListRecord>;
 *     // Same input, but also resolves the CURRENT item count via
 *     // listItemsCounter (never by loading every enriched item row).
 *     executeDetailed(input: {
 *       userId: string;
 *       listId: string;
 *       name: string;
 *       description?: string;
 *     }): Promise<{ list: ListRecord; itemCount: number }>;
 *   }
 *
 * Behavior: ownership check (assertOwnedList — 404, never 403) FIRST, then a
 * case-insensitive collision check against the caller's OTHER lists
 * (excluding this one), then update. Anti-enumeration/ownership rules mirror
 * every other module (tracking, favorites): "doesn't exist" and "belongs to
 * someone else" both throw ListNotFoundError.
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

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildRecord(overrides: Partial<ListRecord> = {}): ListRecord {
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

function createDeps() {
  const listRepository = {
    findById: jest.fn(
      (_listId: string, _userId: string): Promise<ListRecord | null> => Promise.resolve(buildRecord()),
    ),
    findByUserAndNameCaseInsensitive: jest.fn(
      (_userId: string, _name: string, _excludeListId?: string): Promise<ListRecord | null> => Promise.resolve(null),
    ),
    update: jest.fn(
      (listId: string, input: { name: string; description?: string }): Promise<ListRecord> =>
        Promise.resolve(buildRecord({ id: listId, name: input.name, description: input.description ?? null })),
    ),
  };
  const listItemsCounter = {
    countForList: jest.fn((_listId: string): Promise<number> => Promise.resolve(2)),
  };

  return { listRepository, listItemsCounter };
}

function createUseCase(deps: ReturnType<typeof createDeps>): RenameListUseCase {
  return new RenameListUseCase(deps);
}

describe('RenameListUseCase', () => {
  it('should rename the list when it belongs to the caller and the new name is free', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: OWNER_ID, listId: 'list-1', name: 'Weekend Binges' });

    expect(deps.listRepository.update).toHaveBeenCalledWith(
      'list-1',
      expect.objectContaining({ name: 'Weekend Binges' }),
    );
    expect(result.name).toBe('Weekend Binges');
  });

  it('should exclude the list itself from the collision check (renaming to its own current name is a no-op, never a 409)', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, listId: 'list-1', name: 'Feel-Good Shows' });

    expect(deps.listRepository.findByUserAndNameCaseInsensitive).toHaveBeenCalledWith(
      OWNER_ID,
      'Feel-Good Shows',
      'list-1',
    );
    expect(deps.listRepository.update).toHaveBeenCalled();
  });

  it('should throw ListNotFoundError when no such list exists', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: 'missing', name: 'New Name' }),
    ).rejects.toBeInstanceOf(ListNotFoundError);
    expect(deps.listRepository.update).not.toHaveBeenCalled();
  });

  it('should throw ListNotFoundError (never 403) when the list belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(buildRecord({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: 'list-1', name: 'New Name' }),
    ).rejects.toBeInstanceOf(ListNotFoundError);
    expect(deps.listRepository.update).not.toHaveBeenCalled();
  });

  it('should throw DuplicateListNameError when renaming to a DIFFERENT existing list\'s name (case-insensitive)', async () => {
    const deps = createDeps();
    deps.listRepository.findByUserAndNameCaseInsensitive.mockResolvedValue(
      buildRecord({ id: 'list-2', name: 'Weekend Binges' }),
    );
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: 'list-1', name: 'weekend binges' }),
    ).rejects.toBeInstanceOf(DuplicateListNameError);
    expect(deps.listRepository.update).not.toHaveBeenCalled();
  });

  describe('executeDetailed', () => {
    it('should return the renamed list together with its CURRENT item count via the lightweight counter', async () => {
      const deps = createDeps();
      deps.listItemsCounter.countForList.mockResolvedValue(5);
      const useCase = createUseCase(deps);

      const result = await useCase.executeDetailed({ userId: OWNER_ID, listId: 'list-1', name: 'Weekend Binges' });

      expect(deps.listItemsCounter.countForList).toHaveBeenCalledWith('list-1');
      expect(result.list.name).toBe('Weekend Binges');
      expect(result.itemCount).toBe(5);
    });

    it('should propagate ListNotFoundError without ever calling the item counter', async () => {
      const deps = createDeps();
      deps.listRepository.findById.mockResolvedValue(null);
      const useCase = createUseCase(deps);

      await expect(
        useCase.executeDetailed({ userId: OWNER_ID, listId: 'missing', name: 'New Name' }),
      ).rejects.toBeInstanceOf(ListNotFoundError);
      expect(deps.listItemsCounter.countForList).not.toHaveBeenCalled();
    });
  });
});

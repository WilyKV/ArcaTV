import { describe, expect, it, jest } from '@jest/globals';

import { ListItemNotFoundError, ListNotFoundError } from '../../domain/errors.js';
import { RemoveListItemUseCase } from './remove-list-item.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — PRIORITY MAX (the "crossed" BOLA case)
 * ============================================================================
 * Backs `DELETE /api/v1/lists/:listId/items/:itemId` (204 No Content).
 *
 * This use-case is the primary unit-level guard for the CROSSED ownership
 * case explicitly called out in the mission decisions: list A and list B
 * BOTH belong to the same caller; calling
 * `DELETE /lists/A/items/:itemIdBelongingToB` must answer 404
 * (`ListItemNotFoundError`), never delete B's item, and never succeed.
 *
 * Expected contract:
 *
 *   interface ListRecord { id: string; userId: string; ... }
 *   interface ListItemRecord { id: string; listId: string; ... }
 *
 *   interface RemoveListItemListPort { findById(listId: string, userId: string): Promise<ListRecord | null>; }
 *   interface RemoveListItemRepositoryPort {
 *     findById(itemId: string, listId: string): Promise<ListItemRecord | null>;
 *     delete(itemId: string): Promise<void>;
 *   }
 *
 *   class RemoveListItemUseCase {
 *     constructor(deps: {
 *       listRepository: RemoveListItemListPort;
 *       listItemRepository: RemoveListItemRepositoryPort;
 *     });
 *     execute(input: { userId: string; listId: string; itemId: string }): Promise<void>;
 *   }
 *
 * Behavior, IN ORDER:
 *   1. `listRepository.findById(listId)` + `assertOwnedList(list, userId)` —
 *      the list itself must belong to the caller. 404 `ListNotFoundError`
 *      otherwise (e.g. list belongs to a different user entirely).
 *   2. `listItemRepository.findById(itemId)` + `assertOwnedListItem(item,
 *      listId)` — the item must belong to THIS SPECIFIC list (not just to
 *      the caller). 404 `ListItemNotFoundError` if the item never existed,
 *      OR belongs to a DIFFERENT list (including one owned by the same
 *      caller — the crossed case).
 *   3. Only then, `listItemRepository.delete(itemId)`.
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
const LIST_A_ID = 'list-a';
const LIST_B_ID = 'list-b';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function listRecord(id: string, overrides: Partial<ListRecord> = {}): ListRecord {
  return {
    id,
    userId: OWNER_ID,
    name: `List ${id}`,
    description: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function itemRecord(overrides: Partial<ListItemRecord> = {}): ListItemRecord {
  return {
    id: 'item-1',
    listId: LIST_A_ID,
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
      (listId: string, _userId: string): Promise<ListRecord | null> => Promise.resolve(listRecord(listId)),
    ),
  };
  const listItemRepository = {
    findById: jest.fn(
      (_itemId: string, _listId: string): Promise<ListItemRecord | null> => Promise.resolve(itemRecord()),
    ),
    delete: jest.fn((_itemId: string): Promise<void> => Promise.resolve(undefined)),
  };

  return { listRepository, listItemRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): RemoveListItemUseCase {
  return new RemoveListItemUseCase(deps);
}

describe('RemoveListItemUseCase', () => {
  it('should delete the item when both the list and the item belong to the caller and match each other', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, listId: LIST_A_ID, itemId: 'item-1' });

    expect(deps.listItemRepository.delete).toHaveBeenCalledWith('item-1');
  });

  it('should throw ListNotFoundError when the list itself does not exist, and never query the item', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_A_ID, itemId: 'item-1' }),
    ).rejects.toBeInstanceOf(ListNotFoundError);
    expect(deps.listItemRepository.findById).not.toHaveBeenCalled();
    expect(deps.listItemRepository.delete).not.toHaveBeenCalled();
  });

  it('should throw ListNotFoundError when the list belongs to a DIFFERENT user, and never query the item', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(listRecord(LIST_A_ID, { userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_A_ID, itemId: 'item-1' }),
    ).rejects.toBeInstanceOf(ListNotFoundError);
    expect(deps.listItemRepository.findById).not.toHaveBeenCalled();
  });

  it('should throw ListItemNotFoundError when the item never existed', async () => {
    const deps = createDeps();
    deps.listItemRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_A_ID, itemId: 'missing' }),
    ).rejects.toBeInstanceOf(ListItemNotFoundError);
    expect(deps.listItemRepository.delete).not.toHaveBeenCalled();
  });

  it('THE CROSSED CASE: should throw ListItemNotFoundError (404, never delete) when itemId belongs to a DIFFERENT list owned by the SAME caller', async () => {
    const deps = createDeps();
    // The list named in the URL (A) legitimately belongs to the caller...
    deps.listRepository.findById.mockImplementation((listId: string) => Promise.resolve(listRecord(listId)));
    // ...but the item id given actually belongs to list B (also the caller's own).
    deps.listItemRepository.findById.mockResolvedValue(itemRecord({ listId: LIST_B_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_A_ID, itemId: 'item-of-b' }),
    ).rejects.toBeInstanceOf(ListItemNotFoundError);
    expect(deps.listItemRepository.delete).not.toHaveBeenCalled();
  });

  it('produces the SAME error class for "item never existed" and "item belongs to a different list" (anti-enumeration)', async () => {
    const depsNeverExisted = createDeps();
    depsNeverExisted.listItemRepository.findById.mockResolvedValue(null);
    const depsCrossed = createDeps();
    depsCrossed.listItemRepository.findById.mockResolvedValue(itemRecord({ listId: LIST_B_ID }));

    let neverExistedMessage = '';
    let crossedMessage = '';
    try {
      await createUseCase(depsNeverExisted).execute({ userId: OWNER_ID, listId: LIST_A_ID, itemId: 'x' });
    } catch (error) {
      neverExistedMessage = (error as Error).message;
    }
    try {
      await createUseCase(depsCrossed).execute({ userId: OWNER_ID, listId: LIST_A_ID, itemId: 'x' });
    } catch (error) {
      crossedMessage = (error as Error).message;
    }

    expect(neverExistedMessage).toBe(crossedMessage);
    expect(neverExistedMessage.length).toBeGreaterThan(0);
  });
});

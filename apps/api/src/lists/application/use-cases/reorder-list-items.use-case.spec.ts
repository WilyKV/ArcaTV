import { describe, expect, it, jest } from '@jest/globals';

import { ListItemNotFoundError, ListNotFoundError, ListReorderInvalidError } from '../../domain/errors.js';
import { ReorderListItemsUseCase } from './reorder-list-items.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `POST /api/v1/lists/:listId/reorder`. The client submits the
 * COMPLETE ordered list of item ids it wants; the server rewrites `position`
 * 0..n-1 in a single TRANSACTION (all-or-nothing — see
 * lists.integration-spec.ts).
 *
 * Expected contract:
 *
 *   interface ListRecord { id: string; userId: string; ... }
 *
 *   interface ReorderListPort { findById(listId: string, userId: string): Promise<ListRecord | null>; }
 *   interface ReorderListItemsRepositoryPort {
 *     findAllIdsForList(listId: string): Promise<string[]>;
 *     // Applies the FULL plan inside one $transaction — no partial
 *     // application on any single row failing.
 *     reorder(listId: string, plan: Array<{ itemId: string; position: number }>): Promise<void>;
 *   }
 *
 *   class ReorderListItemsUseCase {
 *     constructor(deps: {
 *       listRepository: ReorderListPort;
 *       listItemRepository: ReorderListItemsRepositoryPort;
 *     });
 *     execute(input: { userId: string; listId: string; orderedItemIds: string[] }): Promise<void>;
 *   }
 *
 * Behavior, IN ORDER:
 *   1. Ownership check on the LIST (assertOwnedList — 404 ListNotFoundError).
 *   2. `listItemRepository.findAllIdsForList(listId)` — the list's CURRENT
 *      item ids.
 *   3. `computeReorderPlan(existingItemIds, orderedItemIds)` (pure domain
 *      policy, ../../domain/reorder-policy.ts) — validates the submission:
 *        - `unknown_item_id` (an id foreign to this list, even one from a
 *          DIFFERENT list of the same caller's — the crossed case) -> throws
 *          `ListItemNotFoundError` (404).
 *        - `invalid_set` (missing items, or a duplicate id WITHIN the
 *          submission) -> throws `ListReorderInvalidError` (400) — a
 *          malformed request, not an ownership question.
 *        - `ok` -> proceed.
 *   4. `listItemRepository.reorder(listId, plan)` — applied transactionally.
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
const LIST_ID = 'list-1';
const ITEM_A = 'item-a';
const ITEM_B = 'item-b';
const ITEM_C = 'item-c';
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

function createDeps() {
  const listRepository = {
    findById: jest.fn(
      (_listId: string, _userId: string): Promise<ListRecord | null> => Promise.resolve(buildList()),
    ),
  };
  const listItemRepository = {
    findAllIdsForList: jest.fn((_listId: string): Promise<string[]> => Promise.resolve([ITEM_A, ITEM_B, ITEM_C])),
    reorder: jest.fn(
      (_listId: string, _plan: Array<{ itemId: string; position: number }>): Promise<void> =>
        Promise.resolve(undefined),
    ),
  };

  return { listRepository, listItemRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): ReorderListItemsUseCase {
  return new ReorderListItemsUseCase(deps);
}

describe('ReorderListItemsUseCase', () => {
  it('should reorder the items transactionally, matching the client-submitted order', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, listId: LIST_ID, orderedItemIds: [ITEM_C, ITEM_A, ITEM_B] });

    expect(deps.listItemRepository.reorder).toHaveBeenCalledWith(LIST_ID, [
      { itemId: ITEM_C, position: 0 },
      { itemId: ITEM_A, position: 1 },
      { itemId: ITEM_B, position: 2 },
    ]);
  });

  it('should throw ListNotFoundError when the list does not exist, and never touch item ids', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_ID, orderedItemIds: [ITEM_A] }),
    ).rejects.toBeInstanceOf(ListNotFoundError);
    expect(deps.listItemRepository.findAllIdsForList).not.toHaveBeenCalled();
    expect(deps.listItemRepository.reorder).not.toHaveBeenCalled();
  });

  it('should throw ListNotFoundError (never 403) when the list belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.listRepository.findById.mockResolvedValue(buildList({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_ID, orderedItemIds: [ITEM_A, ITEM_B, ITEM_C] }),
    ).rejects.toBeInstanceOf(ListNotFoundError);
    expect(deps.listItemRepository.reorder).not.toHaveBeenCalled();
  });

  it('should throw ListItemNotFoundError (404) when orderedItemIds contains an id foreign to this list, and never call reorder', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_ID, orderedItemIds: [ITEM_A, ITEM_B, 'item-from-another-list'] }),
    ).rejects.toBeInstanceOf(ListItemNotFoundError);
    expect(deps.listItemRepository.reorder).not.toHaveBeenCalled();
  });

  it('should throw ListReorderInvalidError (400) when orderedItemIds omits an existing item, and never call reorder', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_ID, orderedItemIds: [ITEM_A, ITEM_B] }),
    ).rejects.toBeInstanceOf(ListReorderInvalidError);
    expect(deps.listItemRepository.reorder).not.toHaveBeenCalled();
  });

  it('should throw ListReorderInvalidError (400) when orderedItemIds contains a duplicate id, and never call reorder', async () => {
    const deps = createDeps();
    deps.listItemRepository.findAllIdsForList.mockResolvedValue([ITEM_A, ITEM_B]);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, listId: LIST_ID, orderedItemIds: [ITEM_A, ITEM_A] }),
    ).rejects.toBeInstanceOf(ListReorderInvalidError);
    expect(deps.listItemRepository.reorder).not.toHaveBeenCalled();
  });

  it('should succeed as a no-op reorder for an already-empty list given an empty submission', async () => {
    const deps = createDeps();
    deps.listItemRepository.findAllIdsForList.mockResolvedValue([]);
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, listId: LIST_ID, orderedItemIds: [] });

    expect(deps.listItemRepository.reorder).toHaveBeenCalledWith(LIST_ID, []);
  });
});

import { assertOwnedList } from '../assert-owned-list.js';
import { computeReorderPlan } from '../../domain/reorder-policy.js';
import { ListItemNotFoundError, ListReorderInvalidError } from '../../domain/errors.js';
import type { ListRecord } from '../list.js';

/**
 * Backs `POST /api/v1/lists/:listId/reorder`. The client submits the
 * COMPLETE ordered list of item ids it wants; the server rewrites
 * `position` 0..n-1 in a single TRANSACTION.
 *
 * Behavior, IN ORDER:
 *   1. Ownership check on the LIST (assertOwnedList — 404 ListNotFoundError).
 *   2. `listItemRepository.findAllIdsForList(listId)` — the list's CURRENT
 *      item ids.
 *   3. `computeReorderPlan(existingItemIds, orderedItemIds)` — validates the
 *      submission.
 *   4. `listItemRepository.reorder(listId, plan)` — applied transactionally.
 */

export interface ReorderListPort {
  findById(listId: string, userId: string): Promise<ListRecord | null>;
}

export interface ReorderListItemsRepositoryPort {
  findAllIdsForList(listId: string): Promise<string[]>;
  reorder(listId: string, plan: Array<{ itemId: string; position: number }>): Promise<void>;
}

export interface ReorderListItemsUseCaseDeps {
  listRepository: ReorderListPort;
  listItemRepository: ReorderListItemsRepositoryPort;
}

export interface ReorderListItemsInput {
  userId: string;
  listId: string;
  orderedItemIds: string[];
}

export class ReorderListItemsUseCase {
  constructor(private readonly deps: ReorderListItemsUseCaseDeps) {}

  async execute(input: ReorderListItemsInput): Promise<void> {
    const list = await this.deps.listRepository.findById(input.listId, input.userId);
    assertOwnedList(list, input.userId);

    const existingItemIds = await this.deps.listItemRepository.findAllIdsForList(input.listId);
    const plan = computeReorderPlan(existingItemIds, input.orderedItemIds);

    if (plan.status === 'unknown_item_id') {
      throw new ListItemNotFoundError();
    }
    if (plan.status === 'invalid_set') {
      throw new ListReorderInvalidError();
    }

    await this.deps.listItemRepository.reorder(input.listId, plan.plan);
  }
}

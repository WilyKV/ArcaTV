import { assertOwnedList } from '../assert-owned-list.js';
import { assertOwnedListItem } from '../assert-owned-list-item.js';
import type { ListItemRecord, ListRecord } from '../list.js';

/**
 * Backs `DELETE /api/v1/lists/:listId/items/:itemId` (204 No Content).
 *
 * PRIORITY MAX (the "crossed" BOLA case): list A and list B BOTH belong to
 * the same caller; calling `DELETE /lists/A/items/:itemIdBelongingToB` must
 * answer 404 (`ListItemNotFoundError`), never delete B's item, and never
 * succeed.
 *
 * Behavior, IN ORDER:
 *   1. `listRepository.findById(listId)` + `assertOwnedList` — the list
 *      itself must belong to the caller.
 *   2. `listItemRepository.findById(itemId)` + `assertOwnedListItem` — the
 *      item must belong to THIS SPECIFIC list.
 *   3. Only then, `listItemRepository.delete(itemId)`.
 */

export interface RemoveListItemListPort {
  findById(listId: string, userId: string): Promise<ListRecord | null>;
}

export interface RemoveListItemRepositoryPort {
  findById(itemId: string, listId: string): Promise<ListItemRecord | null>;
  delete(itemId: string): Promise<void>;
}

export interface RemoveListItemUseCaseDeps {
  listRepository: RemoveListItemListPort;
  listItemRepository: RemoveListItemRepositoryPort;
}

export interface RemoveListItemInput {
  userId: string;
  listId: string;
  itemId: string;
}

export class RemoveListItemUseCase {
  constructor(private readonly deps: RemoveListItemUseCaseDeps) {}

  async execute(input: RemoveListItemInput): Promise<void> {
    const list = await this.deps.listRepository.findById(input.listId, input.userId);
    assertOwnedList(list, input.userId);

    const item = await this.deps.listItemRepository.findById(input.itemId, input.listId);
    assertOwnedListItem(item, input.listId);

    await this.deps.listItemRepository.delete(input.itemId);
  }
}

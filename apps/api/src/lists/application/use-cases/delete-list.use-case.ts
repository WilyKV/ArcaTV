import { assertOwnedList } from '../assert-owned-list.js';
import type { ListRecord } from '../list.js';

/**
 * Backs `DELETE /api/v1/lists/:listId` (204 No Content on success).
 *
 * CASCADE: `ListItem.list` has `onDelete: Cascade` at the DB level —
 * deleting a `List` row deletes every `ListItem` row that references it
 * automatically. This use-case's `delete()` call does NOT need to (and must
 * NOT) separately delete the list's items itself.
 *
 * Ownership / anti-enumeration: "doesn't exist" and "belongs to someone
 * else" both throw `ListNotFoundError` (404), never a 403.
 */

export interface DeleteListRepositoryPort {
  findById(listId: string, userId: string): Promise<ListRecord | null>;
  delete(listId: string): Promise<void>;
}

export interface DeleteListUseCaseDeps {
  listRepository: DeleteListRepositoryPort;
}

export interface DeleteListInput {
  userId: string;
  listId: string;
}

export class DeleteListUseCase {
  constructor(private readonly deps: DeleteListUseCaseDeps) {}

  async execute(input: DeleteListInput): Promise<void> {
    const list = await this.deps.listRepository.findById(input.listId, input.userId);
    assertOwnedList(list, input.userId);
    await this.deps.listRepository.delete(input.listId);
  }
}

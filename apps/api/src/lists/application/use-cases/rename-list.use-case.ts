import { assertOwnedList } from '../assert-owned-list.js';
import { DuplicateListNameError } from '../../domain/errors.js';
import type { ListRecord } from '../list.js';

/**
 * Backs `PATCH /api/v1/lists/:listId`.
 *
 * Behavior: ownership check (assertOwnedList — 404, never 403) FIRST, then a
 * case-insensitive collision check against the caller's OTHER lists
 * (excluding this one), then update. "doesn't exist" and "belongs to
 * someone else" both throw ListNotFoundError.
 */

export interface RenameListRepositoryPort {
  findById(listId: string, userId: string): Promise<ListRecord | null>;
  findByUserAndNameCaseInsensitive(userId: string, name: string, excludeListId?: string): Promise<ListRecord | null>;
  update(listId: string, input: { name: string; description?: string }): Promise<ListRecord>;
}

export interface RenameListUseCaseDeps {
  listRepository: RenameListRepositoryPort;
}

export interface RenameListInput {
  userId: string;
  listId: string;
  name: string;
  description?: string;
}

export class RenameListUseCase {
  constructor(private readonly deps: RenameListUseCaseDeps) {}

  async execute(input: RenameListInput): Promise<ListRecord> {
    const list = await this.deps.listRepository.findById(input.listId, input.userId);
    assertOwnedList(list, input.userId);

    const collision = await this.deps.listRepository.findByUserAndNameCaseInsensitive(
      input.userId,
      input.name,
      input.listId,
    );
    if (collision !== null) {
      throw new DuplicateListNameError();
    }

    return this.deps.listRepository.update(input.listId, {
      name: input.name,
      ...(input.description !== undefined ? { description: input.description } : {}),
    });
  }
}

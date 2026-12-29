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
  update(listId: string, input: { name: string; description?: string; coverImage?: string | null }): Promise<ListRecord>;
}

/**
 * perf (review point 3): a lightweight count port — `executeDetailed` uses
 * this instead of loading every enriched item row just to read its length.
 */
export interface RenameListItemsCounterPort {
  countForList(listId: string): Promise<number>;
}

export interface RenameListUseCaseDeps {
  listRepository: RenameListRepositoryPort;
  listItemsCounter: RenameListItemsCounterPort;
}

export interface RenameListInput {
  userId: string;
  listId: string;
  name: string;
  description?: string;
  coverImage?: string | null;
}

export interface RenameListDetailedResult {
  list: ListRecord;
  itemCount: number;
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
      ...(input.coverImage !== undefined ? { coverImage: input.coverImage } : {}),
    });
  }

  /**
   * Same behavior as `execute()`, but also resolves the renamed list's
   * CURRENT item count — via a lightweight `count`, never by loading every
   * enriched item row (contrast with the old `getListUseCase.execute` call
   * `ListsController.renameList` used to make just to read `.length`). Kept
   * as a second method (mirrors `UpdateTrackedItemStatusUseCase
   * .executeDetailed`'s own rationale) so `execute()`'s unit contract
   * (rename-list.use-case.spec.ts) stays exactly a `ListRecord`.
   */
  async executeDetailed(input: RenameListInput): Promise<RenameListDetailedResult> {
    const list = await this.execute(input);
    const itemCount = await this.deps.listItemsCounter.countForList(input.listId);
    return { list, itemCount };
  }
}

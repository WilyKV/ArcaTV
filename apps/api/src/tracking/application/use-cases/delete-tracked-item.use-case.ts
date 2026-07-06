import { TrackedItemNotFoundError } from '../../domain/errors.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `DELETE /api/v1/tracking/items/:trackedItemId` (204 No Content).
 *
 * CRITICAL data-retention rule (InitialPrompt.md tracking decision):
 * `EpisodeWatch` rows are user data (watch history) and are NEVER deleted as
 * a side effect of deleting a `TrackedItem` — at the schema level
 * `EpisodeWatch` has no FK to `TrackedItem` at all, so there is structurally
 * no cascade to worry about. `episodeWatchAdmin` exists for a possible future
 * explicit "wipe my history" feature but is never called here.
 *
 * Ownership / anti-enumeration: same as UpdateTrackedItemStatusUseCase —
 * "doesn't exist" and "belongs to someone else" both throw
 * `TrackedItemNotFoundError` (404), never a 403.
 */

export interface DeleteTrackedItemRepositoryPort {
  findById(trackedItemId: string): Promise<TrackedItemRecord | null>;
  delete(trackedItemId: string): Promise<void>;
}

export interface EpisodeWatchAdminPort {
  deleteAllForTrackedItem(trackedItemId: string): Promise<void>;
}

export interface DeleteTrackedItemUseCaseDeps {
  trackedItemRepository: DeleteTrackedItemRepositoryPort;
  episodeWatchAdmin: EpisodeWatchAdminPort;
}

export interface DeleteTrackedItemInput {
  userId: string;
  trackedItemId: string;
}

export class DeleteTrackedItemUseCase {
  constructor(private readonly deps: DeleteTrackedItemUseCaseDeps) {}

  async execute(input: DeleteTrackedItemInput): Promise<void> {
    const record = await this.deps.trackedItemRepository.findById(input.trackedItemId);
    if (record === null || record.userId !== input.userId) {
      throw new TrackedItemNotFoundError();
    }
    await this.deps.trackedItemRepository.delete(input.trackedItemId);
  }
}

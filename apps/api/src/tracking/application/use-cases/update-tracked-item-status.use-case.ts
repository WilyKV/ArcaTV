import type { TrackStatus } from '@bingelog/shared';

import { TrackedItemNotFoundError } from '../../domain/errors.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `PATCH /api/v1/tracking/items/:trackedItemId/status`. Ownership /
 * anti-enumeration (OWASP A01): `findById` is not itself scoped by userId at
 * the SQL level in this signature — this use-case compares
 * `record.userId === input.userId` itself and throws `TrackedItemNotFoundError`
 * (never a distinct forbidden/403 error) both when the row doesn't exist AND
 * when it belongs to someone else. No auto-completion of status in v1: this
 * sets EXACTLY the status the caller asked for.
 */

export interface UpdateTrackedItemStatusRepositoryPort {
  findById(trackedItemId: string): Promise<TrackedItemRecord | null>;
  updateStatus(trackedItemId: string, status: TrackStatus): Promise<TrackedItemRecord>;
}

export interface UpdateTrackedItemStatusUseCaseDeps {
  trackedItemRepository: UpdateTrackedItemStatusRepositoryPort;
}

export interface UpdateTrackedItemStatusInput {
  userId: string;
  trackedItemId: string;
  status: TrackStatus;
}

export class UpdateTrackedItemStatusUseCase {
  constructor(private readonly deps: UpdateTrackedItemStatusUseCaseDeps) {}

  async execute(input: UpdateTrackedItemStatusInput): Promise<TrackedItemRecord> {
    const record = await this.deps.trackedItemRepository.findById(input.trackedItemId);
    if (record === null || record.userId !== input.userId) {
      throw new TrackedItemNotFoundError();
    }
    return this.deps.trackedItemRepository.updateStatus(input.trackedItemId, input.status);
  }
}

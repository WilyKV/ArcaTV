import type { TrackStatus } from '@bingelog/shared';

import { assertOwnedTrackedItem } from '../assert-owned-tracked-item.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `PATCH /api/v1/tracking/items/:trackedItemId/status`. Ownership /
 * anti-enumeration (OWASP A01, ADR-0009 defense in depth): `findById` is
 * scoped by userId at the SQL level (layer 3) AND this use-case still
 * compares `record.userId === input.userId` itself via `assertOwnedTrackedItem`
 * (layer 4, redundant by design) and throws `TrackedItemNotFoundError` (never
 * a distinct forbidden/403 error) both when the row doesn't exist AND when it
 * belongs to someone else. No auto-completion of status in v1: this sets
 * EXACTLY the status the caller asked for.
 */

export interface UpdateTrackedItemStatusRepositoryPort {
  findById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null>;
  updateStatus(trackedItemId: string, status: TrackStatus): Promise<TrackedItemRecord>;
}

/**
 * review M1 (layering): resolves the `tmdbId` a `TrackedItemResponse` needs
 * on the wire but a bare `TrackedItemRecord` doesn't carry — see
 * `PrismaTrackingRepository.findTrackedItemTmdbId`'s doc comment. Exists so
 * `executeDetailed()` below can hand `TrackingController` a complete
 * response envelope without the controller ever reaching past this
 * use-case into an infrastructure class itself (mirrors `CatalogController`
 * depending only on use-cases).
 */
export interface UpdateTrackedItemStatusTmdbIdReaderPort {
  findTmdbId(record: Pick<TrackedItemRecord, 'showId' | 'movieId'>): Promise<number>;
}

export interface UpdateTrackedItemStatusUseCaseDeps {
  trackedItemRepository: UpdateTrackedItemStatusRepositoryPort;
  tmdbIdReader: UpdateTrackedItemStatusTmdbIdReaderPort;
}

export interface UpdateTrackedItemStatusInput {
  userId: string;
  trackedItemId: string;
  status: TrackStatus;
}

/** `execute()`'s richer sibling — see `executeDetailed()`'s own doc comment below for why it exists. */
export interface UpdateTrackedItemStatusDetailedResult {
  record: TrackedItemRecord;
  tmdbId: number;
}

export class UpdateTrackedItemStatusUseCase {
  constructor(private readonly deps: UpdateTrackedItemStatusUseCaseDeps) {}

  async execute(input: UpdateTrackedItemStatusInput): Promise<TrackedItemRecord> {
    const record = await this.deps.trackedItemRepository.findById(input.trackedItemId, input.userId);
    assertOwnedTrackedItem(record, input.userId);
    return this.deps.trackedItemRepository.updateStatus(input.trackedItemId, input.status);
  }

  /**
   * Same behavior as `execute()`, but also resolves the updated record's
   * `tmdbId` via `tmdbIdReader` — `TrackingController` calls this instead of
   * `execute()` so it never depends on `PrismaTrackingRepository` (an
   * infrastructure class) directly. Kept as a second method rather than
   * changing `execute()`'s return shape, mirroring
   * `CreateTrackedItemUseCase.executeDetailed()`'s own rationale, so
   * `execute()`'s unit contract (update-tracked-item-status.use-case.spec.ts)
   * stays exactly a `TrackedItemRecord`.
   */
  async executeDetailed(input: UpdateTrackedItemStatusInput): Promise<UpdateTrackedItemStatusDetailedResult> {
    const record = await this.execute(input);
    const tmdbId = await this.deps.tmdbIdReader.findTmdbId(record);
    return { record, tmdbId };
  }
}

import { describe, expect, it, jest } from '@jest/globals';

import { TrackedItemNotFoundError } from '../../domain/errors.js';
import { DeleteTrackedItemUseCase } from './delete-tracked-item.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `DELETE /api/v1/tracking/items/:trackedItemId` (204 No Content on
 * success).
 *
 * Expected contract:
 *
 *   interface TrackedItemRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null;
 *     status: TrackStatus; createdAt: Date; updatedAt: Date;
 *   }
 *
 *   interface DeleteTrackedItemRepositoryPort {
 *     findById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null>;
 *     delete(trackedItemId: string): Promise<void>;
 *   }
 *
 *   // Exposed for completeness (e.g. a future GDPR "delete my account" job)
 *   // — NEVER called by this use-case. Mirrors GetOrSyncShowUseCase's
 *   // deleteSeason/deleteEpisode ports, which document the same "exists on
 *   // the port, never invoked by THIS use-case" contract.
 *   interface EpisodeWatchAdminPort {
 *     deleteAllForTrackedItem(trackedItemId: string): Promise<void>;
 *   }
 *
 *   class DeleteTrackedItemUseCase {
 *     constructor(deps: {
 *       trackedItemRepository: DeleteTrackedItemRepositoryPort;
 *       episodeWatchAdmin: EpisodeWatchAdminPort;
 *     });
 *     execute(input: { userId: string; trackedItemId: string }): Promise<void>;
 *   }
 *
 * CRITICAL data-retention rule (InitialPrompt.md tracking decision):
 * `EpisodeWatch` rows are USER DATA (watch history) and are NEVER deleted as
 * a side effect of deleting a `TrackedItem` — deleting the show/movie from
 * "my tracking" must not erase "I watched these episodes". At the schema
 * level (apps/api/prisma/schema.prisma) `EpisodeWatch` has no FK to
 * `TrackedItem` at all (only to `User`/`Episode`), so there is structurally
 * no cascade to worry about — this use-case reinforces that by never even
 * calling `episodeWatchAdmin.deleteAllForTrackedItem`, though the port exists
 * for a possible future explicit "wipe my history" feature.
 *
 * Ownership / anti-enumeration: same as UpdateTrackedItemStatusUseCase —
 * "doesn't exist" and "belongs to someone else" both throw
 * `TrackedItemNotFoundError` (404), never a 403.
 * ============================================================================
 */

interface TrackedItemRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildRecord(overrides: Partial<TrackedItemRecord> = {}): TrackedItemRecord {
  return {
    id: 'tracked-item-1',
    userId: OWNER_ID,
    showId: 'show-1',
    movieId: null,
    status: 'WATCHING',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const trackedItemRepository = {
    findById: jest.fn(
      (_trackedItemId: string, _userId: string): Promise<TrackedItemRecord | null> =>
        Promise.resolve(buildRecord()),
    ),
    delete: jest.fn((_trackedItemId: string): Promise<void> => Promise.resolve(undefined)),
  };
  const episodeWatchAdmin = {
    deleteAllForTrackedItem: jest.fn((_trackedItemId: string): Promise<void> => Promise.resolve(undefined)),
  };

  return { trackedItemRepository, episodeWatchAdmin };
}

function createUseCase(deps: ReturnType<typeof createDeps>): DeleteTrackedItemUseCase {
  return new DeleteTrackedItemUseCase(deps);
}

describe('DeleteTrackedItemUseCase', () => {
  it('should delete the tracked item when it belongs to the caller', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, trackedItemId: 'tracked-item-1' });

    expect(deps.trackedItemRepository.delete).toHaveBeenCalledWith('tracked-item-1');
  });

  it('should NEVER delete EpisodeWatch history — episodeWatchAdmin.deleteAllForTrackedItem must not be called', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, trackedItemId: 'tracked-item-1' });

    expect(deps.episodeWatchAdmin.deleteAllForTrackedItem).not.toHaveBeenCalled();
  });

  it('should throw TrackedItemNotFoundError when no such tracked item exists', async () => {
    const deps = createDeps();
    deps.trackedItemRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, trackedItemId: 'missing' }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
    expect(deps.trackedItemRepository.delete).not.toHaveBeenCalled();
  });

  it('should throw TrackedItemNotFoundError (never 403) when the tracked item belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.trackedItemRepository.findById.mockResolvedValue(buildRecord({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, trackedItemId: 'tracked-item-1' }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
    expect(deps.trackedItemRepository.delete).not.toHaveBeenCalled();
    expect(deps.episodeWatchAdmin.deleteAllForTrackedItem).not.toHaveBeenCalled();
  });
});

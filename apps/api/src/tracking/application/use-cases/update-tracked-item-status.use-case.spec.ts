import { describe, expect, it, jest } from '@jest/globals';

import { TrackedItemNotFoundError } from '../../domain/errors.js';
import { UpdateTrackedItemStatusUseCase } from './update-tracked-item-status.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `PATCH /api/v1/tracking/items/:trackedItemId/status`.
 *
 * Expected contract:
 *
 *   interface TrackedItemRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null;
 *     status: TrackStatus; createdAt: Date; updatedAt: Date;
 *   }
 *
 *   interface UpdateTrackedItemStatusRepositoryPort {
 *     findById(trackedItemId: string): Promise<TrackedItemRecord | null>;
 *     updateStatus(trackedItemId: string, status: TrackStatus): Promise<TrackedItemRecord>;
 *   }
 *
 *   class UpdateTrackedItemStatusUseCase {
 *     constructor(deps: { trackedItemRepository: UpdateTrackedItemStatusRepositoryPort });
 *     execute(input: { userId: string; trackedItemId: string; status: TrackStatus }): Promise<TrackedItemRecord>;
 *   }
 *
 * Ownership / anti-enumeration (OWASP A01, isolation strict): the repository's
 * `findById` is NOT itself scoped by userId at the SQL level in this
 * signature — the use-case MUST compare `record.userId === input.userId`
 * itself and throw `TrackedItemNotFoundError` (never a distinct
 * forbidden/403 error) both when the row truly doesn't exist AND when it
 * belongs to someone else. This is deliberate: the two cases must be
 * indistinguishable to the caller (see tracking-isolation.e2e-spec.ts). No
 * auto-completion of status in v1 (InitialPrompt.md decision) — this
 * use-case sets EXACTLY the status the caller asked for, nothing more.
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
    status: 'PLANNED',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const trackedItemRepository = {
    findById: jest.fn(
      (_trackedItemId: string): Promise<TrackedItemRecord | null> => Promise.resolve(buildRecord()),
    ),
    updateStatus: jest.fn(
      (trackedItemId: string, status: string): Promise<TrackedItemRecord> =>
        Promise.resolve(buildRecord({ id: trackedItemId, status, updatedAt: NOW })),
    ),
  };

  return { trackedItemRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): UpdateTrackedItemStatusUseCase {
  return new UpdateTrackedItemStatusUseCase(deps);
}

describe('UpdateTrackedItemStatusUseCase', () => {
  it('should update the status when the tracked item belongs to the caller', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({
      userId: OWNER_ID,
      trackedItemId: 'tracked-item-1',
      status: 'WATCHING',
    });

    expect(deps.trackedItemRepository.updateStatus).toHaveBeenCalledWith('tracked-item-1', 'WATCHING');
    expect(result.status).toBe('WATCHING');
  });

  it('should support transitioning to PAUSED (the newly-added status)', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({
      userId: OWNER_ID,
      trackedItemId: 'tracked-item-1',
      status: 'PAUSED',
    });

    expect(result.status).toBe('PAUSED');
  });

  it('should throw TrackedItemNotFoundError when no such tracked item exists', async () => {
    const deps = createDeps();
    deps.trackedItemRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, trackedItemId: 'missing', status: 'WATCHING' }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
    expect(deps.trackedItemRepository.updateStatus).not.toHaveBeenCalled();
  });

  it('should throw TrackedItemNotFoundError (never a forbidden/403 error) when the tracked item belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.trackedItemRepository.findById.mockResolvedValue(buildRecord({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, trackedItemId: 'tracked-item-1', status: 'WATCHING' }),
    ).rejects.toBeInstanceOf(TrackedItemNotFoundError);
    expect(deps.trackedItemRepository.updateStatus).not.toHaveBeenCalled();
  });

  it('should never call updateStatus before ownership has been verified', async () => {
    const deps = createDeps();
    deps.trackedItemRepository.findById.mockResolvedValue(buildRecord({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, trackedItemId: 'tracked-item-1', status: 'DROPPED' }),
    ).rejects.toThrow();
    expect(deps.trackedItemRepository.updateStatus).not.toHaveBeenCalled();
  });
});

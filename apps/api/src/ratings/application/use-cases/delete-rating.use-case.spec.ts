import { describe, expect, it, jest } from '@jest/globals';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `DELETE /api/v1/ratings/:ratingId` (204 No Content on success).
 * Mirrors apps/api/src/tracking/application/use-cases/delete-tracked-item.use-case.ts
 * trait for trait.
 *
 * Expected contract (apps/api/src/ratings/application/use-cases/delete-rating.use-case.ts):
 *
 *   interface RatingRecord { id: string; userId: string; ... }
 *
 *   interface DeleteRatingRepositoryPort {
 *     findById(ratingId: string, userId: string): Promise<RatingRecord | null>;
 *     delete(ratingId: string): Promise<void>;
 *   }
 *
 *   class DeleteRatingUseCase {
 *     constructor(deps: { ratingRepository: DeleteRatingRepositoryPort });
 *     execute(input: { userId: string; ratingId: string }): Promise<void>;
 *   }
 *
 * Ownership / anti-enumeration (ADR-0009, couche 4): `findById` is called
 * scoped by BOTH ratingId and userId, then `assertOwnedRating` (couche 4)
 * guards the result — "doesn't exist" and "belongs to someone else" both
 * throw `RatingNotFoundError` (404), never a 403.
 * ============================================================================
 */

import { RatingNotFoundError } from '../../domain/errors.js';
import { DeleteRatingUseCase } from './delete-rating.use-case.js';

interface RatingRecord {
  id: string;
  userId: string;
  showId: string | null;
  seasonId: string | null;
  episodeId: string | null;
  movieId: string | null;
  score: number;
  comment: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildRecord(overrides: Partial<RatingRecord> = {}): RatingRecord {
  return {
    id: 'rating-1',
    userId: OWNER_ID,
    showId: 'show-1',
    seasonId: null,
    episodeId: null,
    movieId: null,
    score: 8,
    comment: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const ratingRepository = {
    findById: jest.fn(
      (_ratingId: string, _userId: string): Promise<RatingRecord | null> => Promise.resolve(buildRecord()),
    ),
    delete: jest.fn((_ratingId: string): Promise<void> => Promise.resolve(undefined)),
  };

  return { ratingRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): DeleteRatingUseCase {
  return new DeleteRatingUseCase(deps);
}

describe('DeleteRatingUseCase', () => {
  it('should scope findById by BOTH ratingId and userId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, ratingId: 'rating-1' });

    expect(deps.ratingRepository.findById).toHaveBeenCalledWith('rating-1', OWNER_ID);
  });

  it('should delete the rating when it belongs to the caller', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, ratingId: 'rating-1' });

    expect(deps.ratingRepository.delete).toHaveBeenCalledWith('rating-1');
  });

  it('should throw RatingNotFoundError when no such rating exists', async () => {
    const deps = createDeps();
    deps.ratingRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, ratingId: 'missing' })).rejects.toBeInstanceOf(
      RatingNotFoundError,
    );
    expect(deps.ratingRepository.delete).not.toHaveBeenCalled();
  });

  it('should throw RatingNotFoundError (never 403) when the rating belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.ratingRepository.findById.mockResolvedValue(buildRecord({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, ratingId: 'rating-1' })).rejects.toBeInstanceOf(
      RatingNotFoundError,
    );
    expect(deps.ratingRepository.delete).not.toHaveBeenCalled();
  });
});

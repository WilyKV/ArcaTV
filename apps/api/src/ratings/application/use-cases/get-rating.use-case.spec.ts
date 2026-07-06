import { describe, expect, it, jest } from '@jest/globals';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `GET /api/v1/ratings/:ratingId`. Mirrors
 * apps/api/src/tracking/application/use-cases/get-progress.use-case.ts's
 * ownership-guard shape (scoped findById + assertOwnedRating), minus any
 * derived computation — this use-case just returns the record as-is.
 *
 * Expected contract (apps/api/src/ratings/application/use-cases/get-rating.use-case.ts):
 *
 *   interface GetRatingRepositoryPort {
 *     findById(ratingId: string, userId: string): Promise<RatingRecord | null>;
 *   }
 *
 *   class GetRatingUseCase {
 *     constructor(deps: { ratingRepository: GetRatingRepositoryPort });
 *     execute(input: { userId: string; ratingId: string }): Promise<RatingRecord>;
 *   }
 *
 * Ownership / anti-enumeration (ADR-0009): "doesn't exist" and "belongs to
 * someone else" both throw `RatingNotFoundError` (404), never a 403.
 * ============================================================================
 */

import { RatingNotFoundError } from '../../domain/errors.js';
import { GetRatingUseCase } from './get-rating.use-case.js';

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
    comment: 'Solid.',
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
  };

  return { ratingRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetRatingUseCase {
  return new GetRatingUseCase(deps);
}

describe('GetRatingUseCase', () => {
  it('should scope findById by BOTH ratingId and userId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, ratingId: 'rating-1' });

    expect(deps.ratingRepository.findById).toHaveBeenCalledWith('rating-1', OWNER_ID);
  });

  it('should return the rating record as-is when it belongs to the caller', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: OWNER_ID, ratingId: 'rating-1' });

    expect(result).toEqual(buildRecord());
  });

  it('should throw RatingNotFoundError when no such rating exists', async () => {
    const deps = createDeps();
    deps.ratingRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, ratingId: 'missing' })).rejects.toBeInstanceOf(
      RatingNotFoundError,
    );
  });

  it('should throw RatingNotFoundError (never 403) when the rating belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.ratingRepository.findById.mockResolvedValue(buildRecord({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, ratingId: 'rating-1' })).rejects.toBeInstanceOf(
      RatingNotFoundError,
    );
  });
});

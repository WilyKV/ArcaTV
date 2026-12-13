import { assertOwnedRating } from '../assert-owned-rating.js';
import type { RatingRecord } from '../rating-record.js';

/**
 * Backs `GET /api/v1/ratings/:ratingId`. Mirrors
 * apps/api/src/tracking/application/use-cases/get-progress.use-case.ts's
 * ownership-guard shape (scoped findById + assertOwnedRating), minus any
 * derived computation — this use-case just returns the record as-is.
 */
export interface GetRatingRepositoryPort {
  findById(ratingId: string, userId: string): Promise<RatingRecord | null>;
}

export interface GetRatingUseCaseDeps {
  ratingRepository: GetRatingRepositoryPort;
}

export class GetRatingUseCase {
  constructor(private readonly deps: GetRatingUseCaseDeps) {}

  async execute(input: { userId: string; ratingId: string }): Promise<RatingRecord> {
    const record = await this.deps.ratingRepository.findById(input.ratingId, input.userId);
    assertOwnedRating(record, input.userId);
    return record;
  }
}

import { assertOwnedRating } from '../assert-owned-rating.js';
import type { RatingRecord } from '../rating-record.js';

/**
 * Backs `DELETE /api/v1/ratings/:ratingId` (204 No Content on success).
 * Mirrors apps/api/src/tracking/application/use-cases/delete-tracked-item.use-case.ts.
 */
export interface DeleteRatingRepositoryPort {
  findById(ratingId: string, userId: string): Promise<RatingRecord | null>;
  delete(ratingId: string): Promise<void>;
}

export interface DeleteRatingUseCaseDeps {
  ratingRepository: DeleteRatingRepositoryPort;
}

export class DeleteRatingUseCase {
  constructor(private readonly deps: DeleteRatingUseCaseDeps) {}

  async execute(input: { userId: string; ratingId: string }): Promise<void> {
    const record = await this.deps.ratingRepository.findById(input.ratingId, input.userId);
    assertOwnedRating(record, input.userId);
    await this.deps.ratingRepository.delete(record.id);
  }
}

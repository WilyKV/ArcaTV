import { assertOwnedFavorite } from '../assert-owned-favorite.js';
import type { FavoriteRecord } from '../favorite.js';

/**
 * Backs `DELETE /api/v1/favorites/:favoriteId` (204 No Content on success).
 *
 * IDEMPOTENCE NOTE: "remove is idempotent" here means the standard HTTP
 * DELETE idempotence property — calling it once or a hundred times leaves the
 * SERVER STATE identical (the favorite is gone) — it does NOT mean every call
 * returns 204. Re-deleting an already-gone favorite throws
 * `FavoriteNotFoundError` (404), exactly like tracking's
 * `DeleteTrackedItemUseCase`.
 *
 * Ownership / anti-enumeration: "doesn't exist" and "belongs to someone
 * else" both throw `FavoriteNotFoundError` (404), never a 403.
 */

export interface RemoveFavoriteRepositoryPort {
  findById(favoriteId: string, userId: string): Promise<FavoriteRecord | null>;
  delete(favoriteId: string): Promise<void>;
}

export interface RemoveFavoriteUseCaseDeps {
  favoriteRepository: RemoveFavoriteRepositoryPort;
}

export interface RemoveFavoriteInput {
  userId: string;
  favoriteId: string;
}

export class RemoveFavoriteUseCase {
  constructor(private readonly deps: RemoveFavoriteUseCaseDeps) {}

  async execute(input: RemoveFavoriteInput): Promise<void> {
    const record = await this.deps.favoriteRepository.findById(input.favoriteId, input.userId);
    assertOwnedFavorite(record, input.userId);
    await this.deps.favoriteRepository.delete(input.favoriteId);
  }
}

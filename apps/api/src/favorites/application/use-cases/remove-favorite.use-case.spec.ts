import { describe, expect, it, jest } from '@jest/globals';

import { FavoriteNotFoundError } from '../../domain/errors.js';
import { RemoveFavoriteUseCase } from './remove-favorite.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `DELETE /api/v1/favorites/:favoriteId` (204 No Content on success).
 * `:favoriteId` is the id of the FAVORITE resource itself, never a tmdbId or
 * a show/movie id (see packages/shared's `favoriteIdParamSchema`).
 *
 * Expected contract:
 *
 *   interface FavoriteRecord {
 *     id: string; userId: string; showId: string | null; movieId: string | null; createdAt: Date;
 *   }
 *
 *   interface RemoveFavoriteRepositoryPort {
 *     findById(favoriteId: string, userId: string): Promise<FavoriteRecord | null>;
 *     delete(favoriteId: string): Promise<void>;
 *   }
 *
 *   class RemoveFavoriteUseCase {
 *     constructor(deps: { favoriteRepository: RemoveFavoriteRepositoryPort });
 *     execute(input: { userId: string; favoriteId: string }): Promise<void>;
 *   }
 *
 * IDEMPOTENCE NOTE (do not confuse with AddFavoriteUseCase's ADR-0010
 * idempotence): "remove is idempotent" here means the standard HTTP DELETE
 * idempotence property — calling it once or a hundred times leaves the
 * SERVER STATE identical (the favorite is gone) — it does NOT mean every call
 * returns 204. The FIRST delete of an existing, owned favorite returns 204;
 * calling delete AGAIN on the now-gone id throws `FavoriteNotFoundError`
 * (404), exactly like re-deleting an already-deleted TrackedItem does in
 * `DeleteTrackedItemUseCase` — there is no special-cased "already deleted,
 * treat as success" branch.
 *
 * Ownership / anti-enumeration: "doesn't exist" and "belongs to someone
 * else" both throw `FavoriteNotFoundError` (404), never a 403 — see
 * apps/api/test/favorites-isolation.e2e-spec.ts.
 * ============================================================================
 */

interface FavoriteRecord {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  createdAt: Date;
}

const OWNER_ID = 'user-owner';
const OTHER_USER_ID = 'user-other';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function buildRecord(overrides: Partial<FavoriteRecord> = {}): FavoriteRecord {
  return {
    id: 'favorite-1',
    userId: OWNER_ID,
    showId: 'show-1',
    movieId: null,
    createdAt: NOW,
    ...overrides,
  };
}

function createDeps() {
  const favoriteRepository = {
    findById: jest.fn(
      (_favoriteId: string, _userId: string): Promise<FavoriteRecord | null> => Promise.resolve(buildRecord()),
    ),
    delete: jest.fn((_favoriteId: string): Promise<void> => Promise.resolve(undefined)),
  };

  return { favoriteRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): RemoveFavoriteUseCase {
  return new RemoveFavoriteUseCase(deps);
}

describe('RemoveFavoriteUseCase', () => {
  it('should delete the favorite when it belongs to the caller', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, favoriteId: 'favorite-1' });

    expect(deps.favoriteRepository.delete).toHaveBeenCalledWith('favorite-1');
  });

  it('should throw FavoriteNotFoundError when no such favorite exists', async () => {
    const deps = createDeps();
    deps.favoriteRepository.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: OWNER_ID, favoriteId: 'missing' })).rejects.toBeInstanceOf(
      FavoriteNotFoundError,
    );
    expect(deps.favoriteRepository.delete).not.toHaveBeenCalled();
  });

  it('should throw FavoriteNotFoundError (never 403) when the favorite belongs to a DIFFERENT user', async () => {
    const deps = createDeps();
    deps.favoriteRepository.findById.mockResolvedValue(buildRecord({ userId: OTHER_USER_ID }));
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: OWNER_ID, favoriteId: 'favorite-1' }),
    ).rejects.toBeInstanceOf(FavoriteNotFoundError);
    expect(deps.favoriteRepository.delete).not.toHaveBeenCalled();
  });

  it('should throw FavoriteNotFoundError on a SECOND delete of the same (now-gone) favorite — no special "already deleted" success branch', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: OWNER_ID, favoriteId: 'favorite-1' });
    deps.favoriteRepository.findById.mockResolvedValue(null);

    await expect(
      useCase.execute({ userId: OWNER_ID, favoriteId: 'favorite-1' }),
    ).rejects.toBeInstanceOf(FavoriteNotFoundError);
  });
});

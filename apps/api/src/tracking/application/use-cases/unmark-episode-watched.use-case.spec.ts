import { describe, expect, it, jest } from '@jest/globals';

import { EpisodeNotFoundError } from '../../domain/errors.js';
import { UnmarkEpisodeWatchedUseCase } from './unmark-episode-watched.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `DELETE /api/v1/tracking/episodes/:episodeId/watched` (204 No
 * Content). Mirrors MarkEpisodeWatchedUseCase's structure.
 *
 * Expected contract:
 *
 *   interface UnmarkEpisodeWatchedEpisodeReaderPort {
 *     findById(episodeId: string): Promise<{ id: string } | null>;
 *   }
 *
 *   interface UnmarkEpisodeWatchedRepositoryPort {
 *     // Deleting a row that doesn't exist (never watched, or already
 *     // unmarked) is a no-op, NOT an error — deletion is idempotent by
 *     // construction (DELETE ... WHERE user_id = ? AND episode_id = ?
 *     // affects 0 or 1 rows either way).
 *     delete(userId: string, episodeId: string): Promise<void>;
 *   }
 *
 *   class UnmarkEpisodeWatchedUseCase {
 *     constructor(deps: {
 *       episodeReader: UnmarkEpisodeWatchedEpisodeReaderPort;
 *       episodeWatchRepository: UnmarkEpisodeWatchedRepositoryPort;
 *     });
 *     execute(input: { userId: string; episodeId: string }): Promise<void>;
 *   }
 * ============================================================================
 */

const USER_ID = 'user-1';
const EPISODE_ID = 'episode-1';

function createDeps() {
  const episodeReader = {
    findById: jest.fn((_episodeId: string): Promise<{ id: string } | null> => Promise.resolve({ id: EPISODE_ID })),
  };
  const episodeWatchRepository = {
    delete: jest.fn((_userId: string, _episodeId: string): Promise<void> => Promise.resolve(undefined)),
  };

  return { episodeReader, episodeWatchRepository };
}

function createUseCase(deps: ReturnType<typeof createDeps>): UnmarkEpisodeWatchedUseCase {
  return new UnmarkEpisodeWatchedUseCase(deps);
}

describe('UnmarkEpisodeWatchedUseCase', () => {
  it('should delete the watch record scoped to userId + episodeId', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, episodeId: EPISODE_ID });

    expect(deps.episodeWatchRepository.delete).toHaveBeenCalledWith(USER_ID, EPISODE_ID);
  });

  it('should throw EpisodeNotFoundError and never call delete when the episode does not exist', async () => {
    const deps = createDeps();
    deps.episodeReader.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: USER_ID, episodeId: 'missing-episode' }),
    ).rejects.toBeInstanceOf(EpisodeNotFoundError);
    expect(deps.episodeWatchRepository.delete).not.toHaveBeenCalled();
  });

  it('should be idempotent: unmarking an episode that was never marked watched does not throw', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ userId: USER_ID, episodeId: EPISODE_ID })).resolves.toBeUndefined();
  });

  it('should be idempotent across repeated calls: unmarking twice in a row never throws', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, episodeId: EPISODE_ID });

    await expect(useCase.execute({ userId: USER_ID, episodeId: EPISODE_ID })).resolves.toBeUndefined();
    expect(deps.episodeWatchRepository.delete).toHaveBeenCalledTimes(2);
  });
});

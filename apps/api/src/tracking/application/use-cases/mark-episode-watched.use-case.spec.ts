import { describe, expect, it, jest } from '@jest/globals';

import { EpisodeNotFoundError } from '../../domain/errors.js';
import { MarkEpisodeWatchedUseCase } from './mark-episode-watched.use-case.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Backs `POST /api/v1/tracking/episodes/:episodeId/watched`.
 *
 * Expected contract:
 *
 *   interface EpisodeWatchRecord { episodeId: string; userId: string; watchedAt: Date }
 *
 *   interface MarkEpisodeWatchedEpisodeReaderPort {
 *     findById(episodeId: string): Promise<{ id: string } | null>;
 *   }
 *
 *   interface MarkEpisodeWatchedRepositoryPort {
 *     // Idempotent by construction: backed by UNIQUE(user_id, episode_id) at
 *     // the DB level (apps/api/prisma/schema.prisma's EpisodeWatch model).
 *     // Re-marking the same episode updates `watchedAt` in place rather than
 *     // creating a second row or erroring.
 *     markEpisodeWatched(input: { userId: string; episodeId: string; watchedAt: Date }): Promise<EpisodeWatchRecord>;
 *   }
 *
 *   interface ClockPort { now(): Date }
 *
 *   class MarkEpisodeWatchedUseCase {
 *     constructor(deps: {
 *       episodeReader: MarkEpisodeWatchedEpisodeReaderPort;
 *       episodeWatchRepository: MarkEpisodeWatchedRepositoryPort;
 *       clock: ClockPort;
 *     });
 *     execute(input: { userId: string; episodeId: string; watchedAt?: Date }): Promise<EpisodeWatchRecord>;
 *   }
 *
 * Episodes are shared catalog data (not user-owned), so `episodeReader` is
 * NOT scoped by userId — only existence is checked. `episodeWatchRepository`
 * IS always scoped by `userId` (from `@CurrentUser()`, never the body).
 * `watchedAt` defaults to `clock.now()` server-side when the client omits it;
 * a client-supplied value is used as-is (retroactive logging use case).
 * ============================================================================
 */

interface EpisodeWatchRecord {
  episodeId: string;
  userId: string;
  watchedAt: Date;
}

const USER_ID = 'user-1';
const EPISODE_ID = 'episode-1';
const NOW = new Date('2026-07-06T12:00:00.000Z');

function createDeps() {
  const episodeReader = {
    findById: jest.fn((_episodeId: string): Promise<{ id: string } | null> => Promise.resolve({ id: EPISODE_ID })),
  };
  const episodeWatchRepository = {
    markEpisodeWatched: jest.fn(
      (input: { userId: string; episodeId: string; watchedAt: Date }): Promise<EpisodeWatchRecord> =>
        Promise.resolve({ episodeId: input.episodeId, userId: input.userId, watchedAt: input.watchedAt }),
    ),
  };
  const clock = { now: jest.fn((): Date => NOW) };

  return { episodeReader, episodeWatchRepository, clock };
}

function createUseCase(deps: ReturnType<typeof createDeps>): MarkEpisodeWatchedUseCase {
  return new MarkEpisodeWatchedUseCase(deps);
}

describe('MarkEpisodeWatchedUseCase', () => {
  it('should mark the episode watched, scoped to userId, defaulting watchedAt to clock.now()', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, episodeId: EPISODE_ID });

    expect(deps.episodeWatchRepository.markEpisodeWatched).toHaveBeenCalledWith({
      userId: USER_ID,
      episodeId: EPISODE_ID,
      watchedAt: NOW,
    });
    expect(result).toEqual({ episodeId: EPISODE_ID, userId: USER_ID, watchedAt: NOW });
  });

  it('should respect an explicitly supplied watchedAt (retroactive marking)', async () => {
    const deps = createDeps();
    const retroactiveDate = new Date('2020-01-01T20:00:00.000Z');
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, episodeId: EPISODE_ID, watchedAt: retroactiveDate });

    expect(deps.episodeWatchRepository.markEpisodeWatched).toHaveBeenCalledWith(
      expect.objectContaining({ watchedAt: retroactiveDate }),
    );
    expect(deps.clock.now).not.toHaveBeenCalled();
  });

  it('should throw EpisodeNotFoundError and never call markEpisodeWatched when the episode does not exist', async () => {
    const deps = createDeps();
    deps.episodeReader.findById.mockResolvedValue(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ userId: USER_ID, episodeId: 'missing-episode' }),
    ).rejects.toBeInstanceOf(EpisodeNotFoundError);
    expect(deps.episodeWatchRepository.markEpisodeWatched).not.toHaveBeenCalled();
  });

  it('should be idempotent: marking the same episode twice never throws and calls markEpisodeWatched both times (no duplicate error)', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: USER_ID, episodeId: EPISODE_ID });
    await useCase.execute({ userId: USER_ID, episodeId: EPISODE_ID });

    expect(deps.episodeWatchRepository.markEpisodeWatched).toHaveBeenCalledTimes(2);
  });

  it('should scope the write to the calling userId, never any other id (isolation)', async () => {
    const deps = createDeps();
    const useCase = createUseCase(deps);

    await useCase.execute({ userId: 'user-A', episodeId: EPISODE_ID });

    expect(deps.episodeWatchRepository.markEpisodeWatched).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-A' }),
    );
  });
});

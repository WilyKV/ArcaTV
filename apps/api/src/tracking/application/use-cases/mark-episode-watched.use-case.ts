import { EpisodeNotFoundError } from '../../domain/errors.js';
import type { ClockPort } from '../ports/clock.port.js';

/**
 * Backs `POST /api/v1/tracking/episodes/:episodeId/watched`. Episodes are
 * shared catalog data (not user-owned), so `episodeReader` is NOT scoped by
 * userId — only existence is checked. `episodeWatchRepository` IS always
 * scoped by `userId` (from `@CurrentUser()`). Idempotent by construction:
 * backed by UNIQUE(user_id, episode_id) at the DB level — re-marking updates
 * `watchedAt` in place. `watchedAt` defaults to `clock.now()` when omitted; a
 * client-supplied value (retroactive logging) is used as-is.
 */

export interface EpisodeWatchRecord {
  episodeId: string;
  userId: string;
  watchedAt: Date;
}

export interface MarkEpisodeWatchedEpisodeReaderPort {
  findById(episodeId: string): Promise<{ id: string } | null>;
}

export interface MarkEpisodeWatchedRepositoryPort {
  markEpisodeWatched(input: { userId: string; episodeId: string; watchedAt: Date }): Promise<EpisodeWatchRecord>;
}

export interface MarkEpisodeWatchedUseCaseDeps {
  episodeReader: MarkEpisodeWatchedEpisodeReaderPort;
  episodeWatchRepository: MarkEpisodeWatchedRepositoryPort;
  clock: ClockPort;
}

export interface MarkEpisodeWatchedInput {
  userId: string;
  episodeId: string;
  watchedAt?: Date;
}

export class MarkEpisodeWatchedUseCase {
  constructor(private readonly deps: MarkEpisodeWatchedUseCaseDeps) {}

  async execute(input: MarkEpisodeWatchedInput): Promise<EpisodeWatchRecord> {
    const episode = await this.deps.episodeReader.findById(input.episodeId);
    if (episode === null) {
      throw new EpisodeNotFoundError();
    }
    return this.deps.episodeWatchRepository.markEpisodeWatched({
      userId: input.userId,
      episodeId: input.episodeId,
      watchedAt: input.watchedAt ?? this.deps.clock.now(),
    });
  }
}

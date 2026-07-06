import { EpisodeNotFoundError } from '../../domain/errors.js';

/**
 * Backs `DELETE /api/v1/tracking/episodes/:episodeId/watched` (204 No
 * Content). Mirrors MarkEpisodeWatchedUseCase's structure. Deleting a row
 * that doesn't exist (never watched, or already unmarked) is a no-op, NOT an
 * error — deletion is idempotent by construction.
 */

export interface UnmarkEpisodeWatchedEpisodeReaderPort {
  findById(episodeId: string): Promise<{ id: string } | null>;
}

export interface UnmarkEpisodeWatchedRepositoryPort {
  delete(userId: string, episodeId: string): Promise<void>;
}

export interface UnmarkEpisodeWatchedUseCaseDeps {
  episodeReader: UnmarkEpisodeWatchedEpisodeReaderPort;
  episodeWatchRepository: UnmarkEpisodeWatchedRepositoryPort;
}

export interface UnmarkEpisodeWatchedInput {
  userId: string;
  episodeId: string;
}

export class UnmarkEpisodeWatchedUseCase {
  constructor(private readonly deps: UnmarkEpisodeWatchedUseCaseDeps) {}

  async execute(input: UnmarkEpisodeWatchedInput): Promise<void> {
    const episode = await this.deps.episodeReader.findById(input.episodeId);
    if (episode === null) {
      throw new EpisodeNotFoundError();
    }
    await this.deps.episodeWatchRepository.delete(input.userId, input.episodeId);
  }
}

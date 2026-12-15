import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { assertOwnedTrackedItem } from '../assert-owned-tracked-item.js';
import type { BulkMarkWatchedResult } from '../bulk-mark-watched-result.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `DELETE /api/v1/tracking/items/:trackedItemId/watched` — the inverse of
 * MarkShowWatchedUseCase: removes the caller's watch mark from EVERY episode of
 * the show in a single bulk delete, idempotently (re-running once nothing is
 * watched deletes 0). `markedCount` reports how many watch rows were removed. A
 * movie TrackedItem has no episodes: returns `{ markedCount: 0 }` immediately.
 */

export interface UnmarkShowWatchedTrackedItemReaderPort {
  findById(
    trackedItemId: string,
    userId: string,
  ): Promise<Pick<TrackedItemRecord, 'ignoredSeasons' | 'id' | 'userId' | 'showId' | 'movieId'> | null>;
}

export interface UnmarkShowWatchedEpisodeReaderPort {
  findAllByShowId(showId: string): Promise<EpisodeCandidate[]>;
}

export interface UnmarkShowWatchedRepositoryPort {
  findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
  deleteManyWatched(input: { userId: string; episodeIds: string[] }): Promise<void>;
}

export interface UnmarkShowWatchedUseCaseDeps {
  trackedItemReader: UnmarkShowWatchedTrackedItemReaderPort;
  episodeReader: UnmarkShowWatchedEpisodeReaderPort;
  episodeWatchRepository: UnmarkShowWatchedRepositoryPort;
}

export interface UnmarkShowWatchedInput {
  userId: string;
  trackedItemId: string;
}

export class UnmarkShowWatchedUseCase {
  constructor(private readonly deps: UnmarkShowWatchedUseCaseDeps) {}

  async execute(input: UnmarkShowWatchedInput): Promise<BulkMarkWatchedResult> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId, input.userId);
    assertOwnedTrackedItem(record, input.userId);
    if (record.showId === null) {
      return { markedCount: 0 };
    }
    const showId = record.showId;
    const episodes = (await this.deps.episodeReader.findAllByShowId(showId))
      .filter((episode) => !record.ignoredSeasons?.includes(episode.seasonNumber));
    const watchedEpisodeIds = await this.deps.episodeWatchRepository.findWatchedEpisodeIds(input.userId, showId);
    const episodeIds = episodes.map((episode) => episode.id).filter((id) => watchedEpisodeIds.has(id));
    if (episodeIds.length === 0) {
      return { markedCount: 0 };
    }
    await this.deps.episodeWatchRepository.deleteManyWatched({ userId: input.userId, episodeIds });
    return { markedCount: episodeIds.length };
  }
}

import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { assertOwnedTrackedItem } from '../assert-owned-tracked-item.js';
import type { BulkMarkWatchedResult } from '../bulk-mark-watched-result.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `DELETE /api/v1/tracking/items/:trackedItemId/seasons/:seasonNumber/watched`
 * — the inverse of MarkSeasonWatchedUseCase: removes the caller's watch mark
 * from every episode of one season, in a single bulk delete, idempotently
 * (re-running once nothing is watched deletes 0). `markedCount` reports how
 * many watch rows were actually removed. A movie TrackedItem has no seasons:
 * returns `{ markedCount: 0 }` immediately.
 */

export interface UnmarkSeasonWatchedTrackedItemReaderPort {
  findById(
    trackedItemId: string,
    userId: string,
  ): Promise<Pick<TrackedItemRecord, 'id' | 'userId' | 'showId' | 'movieId'> | null>;
}

export interface UnmarkSeasonWatchedEpisodeReaderPort {
  findBySeasonNumber(showId: string, seasonNumber: number): Promise<EpisodeCandidate[]>;
}

export interface UnmarkSeasonWatchedRepositoryPort {
  findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
  deleteManyWatched(input: { userId: string; episodeIds: string[] }): Promise<void>;
}

export interface UnmarkSeasonWatchedUseCaseDeps {
  trackedItemReader: UnmarkSeasonWatchedTrackedItemReaderPort;
  episodeReader: UnmarkSeasonWatchedEpisodeReaderPort;
  episodeWatchRepository: UnmarkSeasonWatchedRepositoryPort;
}

export interface UnmarkSeasonWatchedInput {
  userId: string;
  trackedItemId: string;
  seasonNumber: number;
}

export class UnmarkSeasonWatchedUseCase {
  constructor(private readonly deps: UnmarkSeasonWatchedUseCaseDeps) {}

  async execute(input: UnmarkSeasonWatchedInput): Promise<BulkMarkWatchedResult> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId, input.userId);
    assertOwnedTrackedItem(record, input.userId);
    if (record.showId === null) {
      return { markedCount: 0 };
    }
    const showId = record.showId;
    const episodes = await this.deps.episodeReader.findBySeasonNumber(showId, input.seasonNumber);
    const watchedEpisodeIds = await this.deps.episodeWatchRepository.findWatchedEpisodeIds(input.userId, showId);
    const episodeIds = episodes.map((episode) => episode.id).filter((id) => watchedEpisodeIds.has(id));
    if (episodeIds.length === 0) {
      return { markedCount: 0 };
    }
    await this.deps.episodeWatchRepository.deleteManyWatched({ userId: input.userId, episodeIds });
    return { markedCount: episodeIds.length };
  }
}

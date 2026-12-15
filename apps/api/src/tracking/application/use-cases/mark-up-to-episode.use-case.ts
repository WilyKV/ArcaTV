import { EpisodeNotFoundError } from '../../domain/errors.js';
import { compareBroadcastOrder, type EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { assertOwnedTrackedItem } from '../assert-owned-tracked-item.js';
import type { BulkMarkWatchedResult } from '../bulk-mark-watched-result.js';
import type { ClockPort } from '../ports/clock.port.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `POST /api/v1/tracking/items/:trackedItemId/episodes/:episodeId/watched-up-to`.
 * Bulk-marks every unwatched episode ordered at or BEFORE the target episode
 * (broadcast order), inclusive of the target itself, in one transaction.
 * Naturally idempotent, exactly like MarkSeasonWatchedUseCase. `episodeId`
 * must belong to the SAME show as the TrackedItem — if not found among that
 * show's episodes at all, throws `EpisodeNotFoundError`.
 */

export interface MarkUpToEpisodeTrackedItemReaderPort {
  findById(
    trackedItemId: string,
    userId: string,
  ): Promise<Pick<TrackedItemRecord, 'ignoredSeasons' | 'id' | 'userId' | 'showId' | 'movieId'> | null>;
}

export interface MarkUpToEpisodeEpisodeReaderPort {
  findAllByShowId(showId: string): Promise<EpisodeCandidate[]>;
}

export interface MarkUpToEpisodeRepositoryPort {
  findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
  markManyWatched(input: { userId: string; episodeIds: string[]; watchedAt: Date }): Promise<void>;
}

export interface MarkUpToEpisodeUseCaseDeps {
  trackedItemReader: MarkUpToEpisodeTrackedItemReaderPort;
  episodeReader: MarkUpToEpisodeEpisodeReaderPort;
  episodeWatchRepository: MarkUpToEpisodeRepositoryPort;
  clock: ClockPort;
}

export interface MarkUpToEpisodeInput {
  userId: string;
  trackedItemId: string;
  episodeId: string;
}

export class MarkUpToEpisodeUseCase {
  constructor(private readonly deps: MarkUpToEpisodeUseCaseDeps) {}

  async execute(input: MarkUpToEpisodeInput): Promise<BulkMarkWatchedResult> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId, input.userId);
    assertOwnedTrackedItem(record, input.userId);
    if (record.showId === null) {
      return { markedCount: 0 };
    }
    const showId = record.showId;
    const episodes = (await this.deps.episodeReader.findAllByShowId(showId))
      .filter((episode) => !record.ignoredSeasons?.includes(episode.seasonNumber));
    const target = episodes.find((episode) => episode.id === input.episodeId);
    if (target === undefined) {
      throw new EpisodeNotFoundError();
    }
    const watchedEpisodeIds = await this.deps.episodeWatchRepository.findWatchedEpisodeIds(input.userId, showId);
    const episodeIds = episodes
      .filter((episode) => compareBroadcastOrder(episode, target) <= 0)
      .sort(compareBroadcastOrder)
      .map((episode) => episode.id)
      .filter((id) => !watchedEpisodeIds.has(id));
    if (episodeIds.length === 0) {
      return { markedCount: 0 };
    }
    await this.deps.episodeWatchRepository.markManyWatched({
      userId: input.userId,
      episodeIds,
      watchedAt: this.deps.clock.now(),
    });
    return { markedCount: episodeIds.length };
  }
}

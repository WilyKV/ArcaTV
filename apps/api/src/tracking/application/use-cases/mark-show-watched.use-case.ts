import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import { assertOwnedTrackedItem } from '../assert-owned-tracked-item.js';
import type { BulkMarkWatchedResult } from '../bulk-mark-watched-result.js';
import type { ClockPort } from '../ports/clock.port.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `POST /api/v1/tracking/items/:trackedItemId/watched` — the "déjà
 * regardé" action at the WHOLE-SHOW level. Bulk-marks every not-yet-watched
 * episode of the show as watched in a SINGLE DB transaction
 * (PrismaTrackingRepository.markManyWatched) and idempotently (re-running once
 * everything is watched marks 0 more). A movie TrackedItem has no episodes:
 * returns `{ markedCount: 0 }` immediately. Mirrors MarkSeasonWatchedUseCase,
 * but over ALL episodes (findAllByShowId) rather than one season.
 */

export interface MarkShowWatchedTrackedItemReaderPort {
  findById(
    trackedItemId: string,
    userId: string,
  ): Promise<Pick<TrackedItemRecord, 'ignoredSeasons' | 'id' | 'userId' | 'showId' | 'movieId'> | null>;
}

export interface MarkShowWatchedEpisodeReaderPort {
  findAllByShowId(showId: string): Promise<EpisodeCandidate[]>;
}

export interface MarkShowWatchedRepositoryPort {
  findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
  markManyWatched(input: { userId: string; episodeIds: string[]; watchedAt: Date }): Promise<void>;
}

export interface MarkShowWatchedUseCaseDeps {
  trackedItemReader: MarkShowWatchedTrackedItemReaderPort;
  episodeReader: MarkShowWatchedEpisodeReaderPort;
  episodeWatchRepository: MarkShowWatchedRepositoryPort;
  clock: ClockPort;
}

export interface MarkShowWatchedInput {
  userId: string;
  trackedItemId: string;
}

export class MarkShowWatchedUseCase {
  constructor(private readonly deps: MarkShowWatchedUseCaseDeps) {}

  async execute(input: MarkShowWatchedInput): Promise<BulkMarkWatchedResult> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId, input.userId);
    assertOwnedTrackedItem(record, input.userId);
    if (record.showId === null) {
      return { markedCount: 0 };
    }
    const showId = record.showId;
    const episodes = (await this.deps.episodeReader.findAllByShowId(showId))
      .filter((episode) => !record.ignoredSeasons?.includes(episode.seasonNumber));
    const watchedEpisodeIds = await this.deps.episodeWatchRepository.findWatchedEpisodeIds(input.userId, showId);
    const episodeIds = episodes.map((episode) => episode.id).filter((id) => !watchedEpisodeIds.has(id));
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

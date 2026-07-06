import { TrackedItemNotFoundError } from '../../domain/errors.js';
import type { EpisodeCandidate } from '../../domain/next-episode-policy.js';
import type { BulkMarkWatchedResult } from '../bulk-mark-watched-result.js';
import type { ClockPort } from '../ports/clock.port.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `POST /api/v1/tracking/items/:trackedItemId/seasons/:seasonNumber/watched`.
 * Bulk-marks every not-yet-watched episode of one season as watched, in a
 * SINGLE DB transaction (see PrismaTrackingRepository.markManyWatched) and
 * naturally idempotently (re-running after every episode is already watched
 * marks 0 more). A movie TrackedItem has no seasons: returns
 * `{ markedCount: 0 }` immediately, without calling
 * `episodeReader`/`episodeWatchRepository`.
 */

export interface MarkSeasonWatchedTrackedItemReaderPort {
  findById(trackedItemId: string): Promise<Pick<TrackedItemRecord, 'id' | 'userId' | 'showId' | 'movieId'> | null>;
}

export interface MarkSeasonWatchedEpisodeReaderPort {
  findBySeasonNumber(showId: string, seasonNumber: number): Promise<EpisodeCandidate[]>;
}

export interface MarkSeasonWatchedRepositoryPort {
  findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
  markManyWatched(input: { userId: string; episodeIds: string[]; watchedAt: Date }): Promise<void>;
}

export interface MarkSeasonWatchedUseCaseDeps {
  trackedItemReader: MarkSeasonWatchedTrackedItemReaderPort;
  episodeReader: MarkSeasonWatchedEpisodeReaderPort;
  episodeWatchRepository: MarkSeasonWatchedRepositoryPort;
  clock: ClockPort;
}

export interface MarkSeasonWatchedInput {
  userId: string;
  trackedItemId: string;
  seasonNumber: number;
}

export class MarkSeasonWatchedUseCase {
  constructor(private readonly deps: MarkSeasonWatchedUseCaseDeps) {}

  async execute(input: MarkSeasonWatchedInput): Promise<BulkMarkWatchedResult> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId);
    if (record === null || record.userId !== input.userId) {
      throw new TrackedItemNotFoundError();
    }
    if (record.showId === null) {
      return { markedCount: 0 };
    }
    const showId = record.showId;
    const episodes = await this.deps.episodeReader.findBySeasonNumber(showId, input.seasonNumber);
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

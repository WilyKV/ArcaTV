import { TrackedItemNotFoundError } from '../../domain/errors.js';
import { selectNextEpisode, type EpisodeCandidate } from '../../domain/next-episode-policy.js';
import type { ClockPort } from '../ports/clock.port.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `GET /api/v1/tracking/items/:trackedItemId/next-episode`. Delegates
 * the actual selection to the pure `selectNextEpisode` policy — this
 * use-case's own responsibility is ownership + fetching the right data for
 * the policy to run on. A MOVIE TrackedItem has no "next episode" concept:
 * returns `null` immediately, without ever calling `episodeReader`/
 * `episodeWatchReader`.
 */

export interface GetNextEpisodeTrackedItemReaderPort {
  findById(trackedItemId: string): Promise<Pick<TrackedItemRecord, 'id' | 'userId' | 'showId' | 'movieId'> | null>;
}

export interface GetNextEpisodeEpisodeReaderPort {
  findAllByShowId(showId: string): Promise<EpisodeCandidate[]>;
}

export interface GetNextEpisodeWatchReaderPort {
  findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
}

export interface GetNextEpisodeUseCaseDeps {
  trackedItemReader: GetNextEpisodeTrackedItemReaderPort;
  episodeReader: GetNextEpisodeEpisodeReaderPort;
  episodeWatchReader: GetNextEpisodeWatchReaderPort;
  clock: ClockPort;
}

export interface GetNextEpisodeInput {
  userId: string;
  trackedItemId: string;
}

export class GetNextEpisodeUseCase {
  constructor(private readonly deps: GetNextEpisodeUseCaseDeps) {}

  async execute(input: GetNextEpisodeInput): Promise<EpisodeCandidate | null> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId);
    if (record === null || record.userId !== input.userId) {
      throw new TrackedItemNotFoundError();
    }
    if (record.showId === null) {
      return null;
    }
    const showId = record.showId;
    const episodes = await this.deps.episodeReader.findAllByShowId(showId);
    const watchedEpisodeIds = await this.deps.episodeWatchReader.findWatchedEpisodeIds(input.userId, showId);
    return selectNextEpisode({ episodes, watchedEpisodeIds, now: this.deps.clock.now() });
  }
}

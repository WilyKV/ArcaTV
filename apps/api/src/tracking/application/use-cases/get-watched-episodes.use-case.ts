import { assertOwnedTrackedItem } from '../assert-owned-tracked-item.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `GET /api/v1/tracking/items/:trackedItemId/watched-episodes` —
 * tranche 1 of the "fiche série épisodes enrichie" epic. Deliberately thin:
 * unlike `GetNextEpisodeUseCase` it does not need the full episode list or
 * the next-episode policy, only ownership + the existing
 * `findWatchedEpisodeIds(userId, showId)` reader. A MOVIE TrackedItem has no
 * episodes: returns an empty array immediately, without ever calling
 * `watchReader`.
 */

export interface GetWatchedEpisodesTrackedItemReaderPort {
  findById(
    trackedItemId: string,
    userId: string,
  ): Promise<Pick<TrackedItemRecord, 'id' | 'userId' | 'showId' | 'movieId'> | null>;
}

export interface GetWatchedEpisodesWatchReaderPort {
  findWatchedEpisodeIds(userId: string, showId: string): Promise<ReadonlySet<string>>;
}

export interface GetWatchedEpisodesUseCaseDeps {
  trackedItemReader: GetWatchedEpisodesTrackedItemReaderPort;
  watchReader: GetWatchedEpisodesWatchReaderPort;
}

export interface GetWatchedEpisodesInput {
  userId: string;
  trackedItemId: string;
}

export class GetWatchedEpisodesUseCase {
  constructor(private readonly deps: GetWatchedEpisodesUseCaseDeps) {}

  async execute(input: GetWatchedEpisodesInput): Promise<string[]> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId, input.userId);
    assertOwnedTrackedItem(record, input.userId);
    if (record.showId === null) {
      return [];
    }
    const watchedEpisodeIds = await this.deps.watchReader.findWatchedEpisodeIds(input.userId, record.showId);
    return [...watchedEpisodeIds];
  }
}

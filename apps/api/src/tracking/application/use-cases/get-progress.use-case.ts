import { TrackedItemNotFoundError } from '../../domain/errors.js';
import { calculateShowProgress } from '../../domain/progress-policy.js';
import type { TrackedItemRecord } from '../tracked-item.js';

/**
 * Backs `GET /api/v1/tracking/items/:trackedItemId/progress`. Delegates the
 * watched/total -> percent arithmetic to the pure `calculateShowProgress`
 * policy. A movie's progress is its `TrackStatus` alone (InitialPrompt.md
 * tracking decision) — read directly off the TrackedItem row, never calling
 * `episodeCountReader`/`watchCountReader` for a movie.
 */

export interface GetProgressTrackedItemReaderPort {
  findById(
    trackedItemId: string,
  ): Promise<Pick<TrackedItemRecord, 'id' | 'userId' | 'showId' | 'movieId' | 'status'> | null>;
}

export interface GetProgressEpisodeCountReaderPort {
  countByShowId(showId: string): Promise<number>;
}

export interface GetProgressWatchCountReaderPort {
  countWatchedByUserAndShow(userId: string, showId: string): Promise<number>;
}

/**
 * `status` is a plain `string` here (not `@bingelog/shared`'s `TrackStatus`
 * literal union) for the same reason as `TrackedItemRecord.status` — see its
 * doc comment. `tracking.controller.ts` runs the response through
 * `progressResponseSchema` for real literal validation at the HTTP boundary.
 */
export type ProgressResult =
  | { mediaType: 'show'; watchedEpisodes: number; totalEpisodes: number; percent: number }
  | { mediaType: 'movie'; status: string };

export interface GetProgressUseCaseDeps {
  trackedItemReader: GetProgressTrackedItemReaderPort;
  episodeCountReader: GetProgressEpisodeCountReaderPort;
  watchCountReader: GetProgressWatchCountReaderPort;
}

export interface GetProgressInput {
  userId: string;
  trackedItemId: string;
}

export class GetProgressUseCase {
  constructor(private readonly deps: GetProgressUseCaseDeps) {}

  async execute(input: GetProgressInput): Promise<ProgressResult> {
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId);
    if (record === null || record.userId !== input.userId) {
      throw new TrackedItemNotFoundError();
    }
    if (record.showId === null) {
      return { mediaType: 'movie', status: record.status };
    }
    const showId = record.showId;
    const totalEpisodes = await this.deps.episodeCountReader.countByShowId(showId);
    const watchedEpisodes = await this.deps.watchCountReader.countWatchedByUserAndShow(input.userId, showId);
    return { mediaType: 'show', ...calculateShowProgress({ watchedEpisodes, totalEpisodes }) };
  }
}

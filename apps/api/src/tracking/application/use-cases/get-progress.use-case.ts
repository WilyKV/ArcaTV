import { calculateShowProgress } from '../../domain/progress-policy.js';
import { assertOwnedTrackedItem } from '../assert-owned-tracked-item.js';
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
    userId: string,
  ): Promise<Pick<TrackedItemRecord, 'ignoredSeasons' | 'id' | 'userId' | 'showId' | 'movieId' | 'status'> | null>;
}

export interface GetProgressEpisodeCountReaderPort {
  countByShowId(showId: string, ignored: number[]): Promise<number>;
}

export interface GetProgressWatchCountReaderPort {
  countWatchedByUserAndShow(userId: string, showId: string, ignored: number[]): Promise<number>;
}

/**
 * `status` is a plain `string` here (not `@arcatv/shared`'s `TrackStatus`
 * literal union) for the same reason as `TrackedItemRecord.status` — see its
 * doc comment. `tracking.controller.ts` runs the response through
 * `progressResponseSchema` for real literal validation at the HTTP boundary.
 */
export type ProgressResult =
  | { mediaType: 'show'; watchedEpisodes: number; totalEpisodes: number; percent: number; ignoredSeasons?: number[] }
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
    const record = await this.deps.trackedItemReader.findById(input.trackedItemId, input.userId);
    assertOwnedTrackedItem(record, input.userId);
    if (record.showId === null) {
      return { mediaType: 'movie', status: record.status };
    }
    const showId = record.showId;
    const ignored = record.ignoredSeasons ?? [];
    const totalEpisodes = await this.deps.episodeCountReader.countByShowId(showId, ignored);
    const watchedEpisodes = await this.deps.watchCountReader.countWatchedByUserAndShow(input.userId, showId, ignored);
    return {
      mediaType: 'show',
      ...(ignored.length ? { ignoredSeasons: ignored } : {}),
      ...calculateShowProgress({ watchedEpisodes, totalEpisodes }),
    };
  }
}

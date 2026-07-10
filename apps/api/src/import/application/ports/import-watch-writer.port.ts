import type { TrackStatus } from '@bingelog/shared';

/**
 * Write port for the `import` module's own episode-watch and
 * tracked-show persistence. Deliberately separate from
 * `tracking`'s own write port: a TV Time import batch needs a per-item
 * `watchedAt` (each episode carries its own historical watch date read
 * from the export file), whereas `PrismaTrackingRepository.markManyWatched`
 * takes a single shared `watchedAt` for the whole batch (designed for a
 * user marking a season watched right now). See
 * `apps/api/test/import-watch-writer.integration-spec.ts` for the full
 * rationale and the exact contract pinned down by its tests.
 */
export interface ImportWatchWriterPort {
  markManyWatched(userId: string, watches: Array<{ episodeId: string; watchedAt: Date }>): Promise<void>;
  upsertTrackedShow(userId: string, showId: string, status: TrackStatus): Promise<void>;
  upsertTrackedMovie(userId: string, movieId: string, status: TrackStatus): Promise<void>;
}

/**
 * DI token for `ImportWatchWriterPort` (an interface, erased at runtime,
 * cannot itself be a NestJS provider token).
 */
export const IMPORT_WATCH_WRITER = Symbol('IMPORT_WATCH_WRITER');

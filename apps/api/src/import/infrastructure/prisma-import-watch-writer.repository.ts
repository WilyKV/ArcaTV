import { Injectable } from '@nestjs/common';
import type { TrackStatus } from '@bingelog/shared';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ImportWatchWriterPort } from '../application/ports/import-watch-writer.port.js';

/**
 * Chunk size for `markManyWatched`'s `createMany` calls — bounds each
 * statement's parameter count (3 params/row: userId, episodeId, watchedAt)
 * well under Postgres's 65535 bind-parameter ceiling per statement, and
 * keeps one logical call as a sequence of smaller, resumable round-trips
 * instead of one giant unbounded INSERT.
 */
const WATCH_INSERT_BATCH_SIZE = 1000;

/**
 * Prisma-backed `ImportWatchWriterPort`. `markManyWatched` is a dumb,
 * idempotent batch insert (`skipDuplicates: true` — ON CONFLICT DO NOTHING,
 * first row for a given (userId, episodeId) wins, never overwrites); it
 * deliberately never compares `watchedAt` values. `upsertTrackedShow` is a
 * real last-write-wins upsert, since `TrackedItem.status` represents the
 * user's CURRENT follow status, not a historical log. See
 * `apps/api/test/import-watch-writer.integration-spec.ts` for the full
 * rationale.
 */
@Injectable()
export class PrismaImportWatchWriterRepository implements ImportWatchWriterPort {
  constructor(private readonly prisma: PrismaService) {}

  async markManyWatched(userId: string, watches: Array<{ episodeId: string; watchedAt: Date }>): Promise<void> {
    for (let offset = 0; offset < watches.length; offset += WATCH_INSERT_BATCH_SIZE) {
      const chunk = watches.slice(offset, offset + WATCH_INSERT_BATCH_SIZE);
      await this.prisma.episodeWatch.createMany({
        data: chunk.map((watch) => ({
          userId,
          episodeId: watch.episodeId,
          watchedAt: watch.watchedAt,
        })),
        skipDuplicates: true,
      });
    }
  }

  async upsertTrackedShow(userId: string, showId: string, status: TrackStatus): Promise<void> {
    await this.prisma.trackedItem.upsert({
      where: { userId_showId: { userId, showId } },
      create: { userId, showId, status },
      update: { status },
    });
  }

  async upsertTrackedMovie(userId: string, movieId: string, status: TrackStatus): Promise<void> {
    await this.prisma.trackedItem.upsert({
      where: { userId_movieId: { userId, movieId } },
      create: { userId, movieId, status },
      update: { status },
    });
  }
}

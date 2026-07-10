import { Injectable } from '@nestjs/common';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ImportRatingWriterPort } from '../application/ports/import-rating-writer.port.js';

/**
 * Prisma-backed `ImportRatingWriterPort`. `Rating.score` IS mutable,
 * current-state data, so idempotence here is a real Prisma `upsert`
 * (last-write-wins) rather than "create + catch P2002" — mirrors
 * `PrismaRatingsRepository.upsertForMovie` on the write side, minus the
 * enriched read-back this narrower import-only port has no use for.
 *
 * `Rating.showId`/`seasonId`/`episodeId` are left untouched (`null`) by
 * every call — this repository only ever targets a movie, satisfying the
 * DB-enforced "exactly one target" CHECK constraint.
 */
@Injectable()
export class PrismaImportRatingWriterRepository implements ImportRatingWriterPort {
  constructor(private readonly prisma: PrismaService) {}

  async upsertMovieRating(userId: string, movieId: string, score: number): Promise<void> {
    await this.prisma.rating.upsert({
      where: { userId_movieId: { userId, movieId } },
      create: { userId, movieId, score },
      update: { score },
    });
  }
}

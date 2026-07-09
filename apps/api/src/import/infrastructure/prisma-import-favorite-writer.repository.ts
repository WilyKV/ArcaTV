import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ImportFavoriteWriterPort } from '../application/ports/import-favorite-writer.port.js';

function isUniqueConstraintViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Prisma-backed `ImportFavoriteWriterPort`. `Favorite` rows carry no mutable
 * field to last-write-wins onto (existence IS the whole state), so idempotence
 * here is "create, catch P2002, no-op" — the exact pattern already used by
 * `PrismaFavoritesRepository.create` — rather than a Prisma `upsert`. See
 * `apps/api/test/import-favorite-writer.integration-spec.ts` for the full
 * rationale.
 */
@Injectable()
export class PrismaImportFavoriteWriterRepository implements ImportFavoriteWriterPort {
  constructor(private readonly prisma: PrismaService) {}

  async upsertFavoriteShow(userId: string, showId: string): Promise<void> {
    try {
      await this.prisma.favorite.create({ data: { userId, showId } });
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      // Already favorited — no-op.
    }
  }
}

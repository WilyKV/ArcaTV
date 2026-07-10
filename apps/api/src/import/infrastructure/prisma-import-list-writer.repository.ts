import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ImportListWriterPort } from '../application/ports/import-list-writer.port.js';

function isUniqueConstraintViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Prisma-backed `ImportListWriterPort`. `findOrCreateListByName` is
 * intentionally find-or-create, never "create or 409" — see
 * import-list-writer.port.ts's doc comment and
 * apps/api/test/import-list-writer.integration-spec.ts for the full
 * rationale. `upsertShowListItem`/`upsertMovieListItem` mirror
 * `PrismaImportFavoriteWriterRepository`'s "create + catch P2002" idempotence
 * idiom.
 */
@Injectable()
export class PrismaImportListWriterRepository implements ImportListWriterPort {
  constructor(private readonly prisma: PrismaService) {}

  async findOrCreateListByName(userId: string, name: string): Promise<{ listId: string }> {
    const existing = await this.findByNameCaseInsensitive(userId, name);
    if (existing !== null) {
      return { listId: existing.id };
    }
    try {
      const created = await this.prisma.list.create({ data: { userId, name } });
      return { listId: created.id };
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      // TOCTOU race on the CI-unique index (`lists_user_id_lower_name_key`) —
      // the winner of the race already committed a row, re-find it instead
      // of 409ing (import is always idempotent, never throws
      // DuplicateListNameError).
      const raced = await this.findByNameCaseInsensitive(userId, name);
      if (raced === null) {
        throw error;
      }
      return { listId: raced.id };
    }
  }

  private async findByNameCaseInsensitive(userId: string, name: string): Promise<{ id: string } | null> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT id FROM lists WHERE user_id = ${userId}::uuid AND lower(name) = lower(${name}) LIMIT 1`,
    );
    return rows[0] ?? null;
  }

  async upsertShowListItem(listId: string, showId: string): Promise<void> {
    await this.upsertListItem(listId, { showId });
  }

  async upsertMovieListItem(listId: string, movieId: string): Promise<void> {
    await this.upsertListItem(listId, { movieId });
  }

  private async upsertListItem(listId: string, target: { showId?: string; movieId?: string }): Promise<void> {
    const position = await this.nextPositionFor(listId);
    try {
      await this.prisma.listItem.create({ data: { listId, position, ...target } });
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      // Already in the list (`@@unique([listId, showId])` /
      // `([listId, movieId])`) — no-op.
    }
  }

  private async nextPositionFor(listId: string): Promise<number> {
    const aggregate = await this.prisma.listItem.aggregate({ where: { listId }, _max: { position: true } });
    return (aggregate._max.position ?? -1) + 1;
  }
}

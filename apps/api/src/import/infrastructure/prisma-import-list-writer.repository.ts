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
 * rationale. `upsertShowListItem`/`upsertMovieListItem` compute the next
 * `position` and insert atomically inside a transaction that locks the
 * parent list row first (T-f3) — see the doc comment on
 * `insertListItemAtomically` below for why a bare "read MAX then insert" is
 * not safe under concurrency.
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
    await this.insertListItemAtomically(listId, { showId });
  }

  async upsertMovieListItem(listId: string, movieId: string): Promise<void> {
    await this.insertListItemAtomically(listId, { movieId });
  }

  /**
   * Computes `MAX(position) + 1` and inserts the new `ListItem` atomically,
   * inside a transaction that first takes a row lock (`SELECT ... FOR
   * UPDATE`) on the PARENT `List` row. A bare "aggregate MAX then create" (or
   * even a single `INSERT ... SELECT COALESCE(MAX(position), -1) + 1 ...`
   * with no lock) is NOT safe under real concurrency at Postgres's default
   * READ COMMITTED isolation: `position` has no uniqueness constraint of its
   * own (only `(listId, showId)` / `(listId, movieId)` do), so two
   * concurrent transactions targeting DIFFERENT shows/movies on the SAME
   * list can both read the same `MAX(position)` before either commits and
   * both insert at that same position — a silent lost update `ON CONFLICT
   * DO NOTHING` cannot catch, since the two rows' unique keys differ. Taking
   * `FOR UPDATE` on the list row first forces a second concurrent
   * transaction targeting the same `listId` to block until the first one
   * commits, so the `MAX(position)` it then reads already reflects the
   * first transaction's insert — this is what actually makes the read + the
   * insert atomic, not merely "usually correct". The `create` + catch P2002
   * below (targeting the `(listId, showId)` / `(listId, movieId)` unique
   * index) is what keeps a replayed call for the SAME (list, item) an
   * idempotent no-op.
   */
  private async insertListItemAtomically(
    listId: string,
    target: { showId?: string; movieId?: string },
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM lists WHERE id = ${listId}::uuid FOR UPDATE`);
      const aggregate = await tx.listItem.aggregate({ where: { listId }, _max: { position: true } });
      const position = (aggregate._max.position ?? -1) + 1;
      try {
        await tx.listItem.create({ data: { listId, position, ...target } });
      } catch (error) {
        if (!isUniqueConstraintViolation(error)) {
          throw error;
        }
        // Already in the list (`@@unique([listId, showId])` /
        // `([listId, movieId])`) — no-op.
      }
    });
  }
}

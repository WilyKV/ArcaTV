import { Injectable } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';

import type { ListItemRow } from '../application/use-cases/get-list.use-case.js';
import type { ListSummaryRow } from '../application/use-cases/list-lists.use-case.js';
import type { ListItemRecord, ListRecord } from '../application/list.js';
import { DuplicateListNameError, ListItemInvariantViolationError } from '../domain/errors.js';

export interface CreateListInput {
  userId: string;
  name: string;
  description?: string;
  coverImage?: string;
}

export interface UpdateListInput {
  name: string;
  description?: string;
  coverImage?: string | null;
}

export interface CreateListItemInput {
  listId: string;
  showId?: string;
  movieId?: string;
  frenchTitle?: string;
}

interface ListItemWithMediaRow {
  id: string;
  listId: string;
  showId: string | null;
  movieId: string | null;
  frenchTitle: string | null;
  position: number;
  addedAt: Date;
  show: { tmdbId: number; title: string; posterPath: string | null } | null;
  movie: { tmdbId: number; title: string; posterPath: string | null } | null;
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

const MEDIA_INCLUDE = {
  show: { select: { tmdbId: true, title: true, posterPath: true } },
  movie: { select: { tmdbId: true, title: true, posterPath: true } },
} as const;

/**
 * Single Prisma-backed repository for the whole `lists` module — mirrors
 * `PrismaTrackingRepository`/`PrismaFavoritesRepository`. Every query is
 * explicitly scoped by `userId`/`listId` where relevant (OWASP A01
 * isolation).
 */
@Injectable()
export class PrismaListsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * `CreateListUseCase`'s (userId, name) case-insensitive pre-check is the
   * primary defense against duplicate names, but a genuine TOCTOU race
   * still hits the DB's own case-insensitive UNIQUE index
   * (`lists_user_id_lower_name_key`) — caught here and surfaced as a real
   * 409 `DuplicateListNameError`, NOT absorbed into an idempotent success
   * like `createListItem`/favorites (there is no sensible "existing
   * resource" to return: two distinct rows are racing for one name).
   */
  async createList(input: CreateListInput): Promise<ListRecord> {
    try {
      return await this.prisma.list.create({
        data: {
          userId: input.userId,
          name: input.name,
          description: input.description ?? null,
          ...(input.coverImage !== undefined ? { coverImage: input.coverImage } : {}),
        },
      });
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      throw new DuplicateListNameError();
    }
  }

  /**
   * List name uniqueness is CASE-INSENSITIVE per user, enforced by a
   * hand-added unique index on `(user_id, lower(name))` (Prisma has no
   * declarative support for expression indexes) — so this lookup is a raw
   * query, not a typed `where` filter.
   */
  async findListByUserAndNameCaseInsensitive(
    userId: string,
    name: string,
    excludeListId?: string,
  ): Promise<ListRecord | null> {
    const rows = await this.prisma.$queryRaw<ListRecord[]>(
      Prisma.sql`SELECT id, user_id AS "userId", name, description, created_at AS "createdAt", updated_at AS "updatedAt"
                 FROM lists
                 WHERE user_id = ${userId}::uuid
                   AND lower(name) = lower(${name})
                   ${excludeListId !== undefined ? Prisma.sql`AND id != ${excludeListId}::uuid` : Prisma.empty}
                 LIMIT 1`,
    );
    return rows[0] ?? null;
  }

  /**
   * ADR-0009 layer-3 defense in depth: scoped by `userId` directly in the
   * `where` clause so a cross-user lookup returns `null` at the query level
   * already — `assertOwnedList` (layer 4) still runs downstream as a
   * redundant-by-design second check, so "not found" and "not yours" keep
   * mapping to the exact same 404.
   */
  async findListById(listId: string, userId: string): Promise<ListRecord | null> {
    return this.prisma.list.findUnique({ where: { id: listId, userId } });
  }

  /** Same P2002-race handling as `createList` above — see its doc comment. */
  async updateList(listId: string, input: UpdateListInput): Promise<ListRecord> {
    try {
      return await this.prisma.list.update({
        where: { id: listId },
        data: {
          name: input.name,
          description: input.description ?? null,
          ...(input.coverImage !== undefined ? { coverImage: input.coverImage } : {}),
        },
      });
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      throw new DuplicateListNameError();
    }
  }

  async deleteList(listId: string): Promise<void> {
    await this.prisma.list.delete({ where: { id: listId } });
  }

  /** `itemCount` via Prisma's `_count` relation aggregate — no N+1. */
  async findListsForUser(userId: string): Promise<ListSummaryRow[]> {
    const rows = await this.prisma.list.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: { _count: { select: { items: true } } },
    });
    return rows.map((row) => ({
      listId: row.id,
      name: row.name,
      description: row.description,
      ...(row.coverImage != null ? { coverImage: row.coverImage } : {}),
      itemCount: row._count.items,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  /**
   * ADR-0010 "catch P2002" idempotence pattern, position = current max + 1
   * (or 0 for the first item). Enriches the returned record with the show/
   * movie's title/posterPath via a Prisma `include`.
   */
  async createListItem(input: CreateListItemInput): Promise<{ record: ListItemRecord; created: boolean }> {
    const position = await this.nextPositionFor(input.listId);
    try {
      const row = await this.prisma.listItem.create({
        data: {
          listId: input.listId,
          showId: input.showId ?? null,
          movieId: input.movieId ?? null,
          ...(input.frenchTitle !== undefined ? { frenchTitle: input.frenchTitle } : {}),
          position,
        },
        include: MEDIA_INCLUDE,
      });
      return { record: this.toListItemRecord(row), created: true };
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      const existing = await this.findExistingListItem(input);
      return { record: existing, created: false };
    }
  }

  private async nextPositionFor(listId: string): Promise<number> {
    const aggregate = await this.prisma.listItem.aggregate({ where: { listId }, _max: { position: true } });
    return (aggregate._max.position ?? -1) + 1;
  }

  private async findExistingListItem(input: CreateListItemInput): Promise<ListItemRecord> {
    if (input.showId !== undefined) {
      const row = await this.prisma.listItem.findUniqueOrThrow({
        where: { listId_showId: { listId: input.listId, showId: input.showId } },
        include: MEDIA_INCLUDE,
      });
      return this.toListItemRecord(row);
    }
    // review point 4 (invariant guard): the DB CHECK constraint on
    // `list_items` (prisma/schema.prisma) makes `movieId === undefined` here
    // unreachable in practice (showId is already known undefined) — this
    // guard replaces a silent `input.movieId ?? ''` fallback (which would
    // have looked up a list item by an empty-string movieId) with an
    // explicit, named failure mapped to a 500 by ListsErrorFilter.
    if (input.movieId === undefined) {
      throw new ListItemInvariantViolationError();
    }
    const row = await this.prisma.listItem.findUniqueOrThrow({
      where: { listId_movieId: { listId: input.listId, movieId: input.movieId } },
      include: MEDIA_INCLUDE,
    });
    return this.toListItemRecord(row);
  }

  private toListItemRecord(row: ListItemWithMediaRow): ListItemRecord {
    const media = row.show ?? row.movie;
    return {
      id: row.id,
      listId: row.listId,
      showId: row.showId,
      movieId: row.movieId,
      ...(row.frenchTitle != null ? { frenchTitle: row.frenchTitle } : {}),
      position: row.position,
      addedAt: row.addedAt,
      ...(media !== null ? { title: media.title, posterPath: media.posterPath } : {}),
    };
  }

  /**
   * ADR-0009 layer-3 defense in depth: scoped by `listId` directly in the
   * `where` clause (the caller already owns `listId` via the preceding
   * `assertOwnedList` check) — `assertOwnedListItem` (layer 4) still runs
   * downstream as a redundant-by-design second check.
   */
  async findListItemById(itemId: string, listId: string): Promise<ListItemRecord | null> {
    return this.prisma.listItem.findUnique({ where: { id: itemId, listId } });
  }

  async deleteListItem(itemId: string): Promise<void> {
    await this.prisma.listItem.delete({ where: { id: itemId } });
  }

  /**
   * perf (review point 3): a lightweight `count`, used where the CALLER only
   * needs the number of items (e.g. `RenameListUseCase.executeDetailed`) —
   * avoids loading and enriching every item row just to read `.length`.
   */
  async countItemsForList(listId: string): Promise<number> {
    return this.prisma.listItem.count({ where: { listId } });
  }

  async findListItemsForList(listId: string): Promise<ListItemRow[]> {
    const rows = await this.prisma.listItem.findMany({
      where: { listId },
      orderBy: { position: 'asc' },
      include: MEDIA_INCLUDE,
    });
    return rows.map((row) => this.toListItemRow(row));
  }

  private toListItemRow(row: ListItemWithMediaRow): ListItemRow {
    const media = row.show ?? row.movie;
    if (media === null) {
      throw new Error('ListItem row has neither a show nor a movie relation.');
    }
    return {
      itemId: row.id,
      mediaType: row.showId !== null ? 'show' : 'movie',
      tmdbId: media.tmdbId,
      title: media.title,
      ...(row.frenchTitle != null ? { frenchTitle: row.frenchTitle } : {}),
      posterPath: media.posterPath,
      position: row.position,
      addedAt: row.addedAt,
    };
  }

  async findAllListItemIdsForList(listId: string): Promise<string[]> {
    const rows = await this.prisma.listItem.findMany({ where: { listId }, select: { id: true } });
    return rows.map((row) => row.id);
  }

  /** Applies the FULL plan inside one `$transaction` — no partial application. */
  async reorderListItems(listId: string, plan: Array<{ itemId: string; position: number }>): Promise<void> {
    await this.prisma.$transaction(
      plan.map((entry) =>
        this.prisma.listItem.update({
          where: { id: entry.itemId, listId },
          data: { position: entry.position },
        }),
      ),
    );
  }
}

import { Injectable } from '@nestjs/common';
import { countMarathonViewing, summarizeMarathonDuration, summarizeMarathonProgress, TrackStatus, type ListItemViewing } from '@arcatv/shared';
import { Prisma, type PrismaClient } from '@prisma/client';

import type { ListItemRow } from '../application/use-cases/get-list.use-case.js';
import type { ListSummaryRow, ListViewingOptions } from '../application/use-cases/list-lists.use-case.js';
import type { ListItemRecord, ListRecord } from '../application/list.js';
import { DuplicateListNameError, ListItemInvariantViolationError, ListMediaNotFoundError } from '../domain/errors.js';
import { deriveEffectiveStatus } from '../../tracking/domain/derive-effective-status.policy.js';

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
  seasonNumber?: number;
}

type ListItemTarget = { showId: string } | { movieId: string } | { seasonId: string };

interface ListItemWithMediaRow {
  id: string;
  listId: string;
  showId: string | null;
  movieId: string | null;
  seasonId: string | null;
  frenchTitle: string | null;
  position: number;
  addedAt: Date;
  show: { tmdbId: number; title: string; posterPath: string | null } | null;
  movie: { tmdbId: number; title: string; posterPath: string | null } | null;
  season: {
    seasonNumber: number;
    posterPath: string | null;
    show: { tmdbId: number; title: string; posterPath: string | null };
  } | null;
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

const MEDIA_INCLUDE = {
  show: { select: { tmdbId: true, title: true, posterPath: true } },
  movie: { select: { tmdbId: true, title: true, posterPath: true } },
  season: { select: { seasonNumber: true, posterPath: true, show: { select: { tmdbId: true, title: true, posterPath: true } } } },
} as const;

function viewingInclude(userId: string) {
  const trackedItems = { where: { userId }, select: { status: true, ignoredSeasons: true } };
  const seasons = {
    seasonNumber: true,
    episodes: {
      where: { OR: [{ airDate: null }, { airDate: { lte: new Date() } }] },
      select: { runtimeMinutes: true, watches: { where: { userId }, select: { id: true } } },
    },
  } satisfies Prisma.SeasonSelect;
  return {
    show: { select: { ...MEDIA_INCLUDE.show.select, trackedItems, seasons: { select: seasons } } },
    movie: { select: { ...MEDIA_INCLUDE.movie.select, trackedItems, runtimeMinutes: true } },
    season: { select: { ...MEDIA_INCLUDE.season.select, ...seasons } },
  } satisfies Prisma.ListItemInclude;
}

type ListItemWithViewing = Prisma.ListItemGetPayload<{ include: ReturnType<typeof viewingInclude> }>;

function toListItemViewing(row: ListItemWithViewing): ListItemViewing {
  if (row.movie) {
    const status = row.movie.trackedItems[0]?.status ?? TrackStatus.PLANNED;
    return { status, ...countMarathonViewing([{ runtimeMinutes: row.movie.runtimeMinutes, watched: status === TrackStatus.COMPLETED }]) };
  }
  const tracking = row.show?.trackedItems[0];
  const seasons = row.season ? [row.season] : row.show?.seasons ?? [];
  const episodes = seasons
    .filter((season) => !tracking?.ignoredSeasons.includes(season.seasonNumber))
    .flatMap((season) => season.episodes.map((episode) => ({
      runtimeMinutes: episode.runtimeMinutes,
      watched: episode.watches.length > 0,
    })));
  const totals = countMarathonViewing(episodes);
  const status = deriveEffectiveStatus({
    mediaType: 'show',
    status: tracking?.status ?? TrackStatus.PLANNED,
    totalEpisodes: totals.totalUnits,
    watchedEpisodes: totals.watchedUnits,
  });
  return { status, ...totals };
}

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
  async findListsForUser(userId: string, { includeProgress, includeDuration }: ListViewingOptions = {}): Promise<ListSummaryRow[]> {
    const lists = this.prisma.list.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: { _count: { select: { items: true } } },
    });
    const [rows, viewingByList] = await Promise.all([
      lists,
      includeProgress || includeDuration ? this.findViewingForUser(userId) : undefined,
    ]);
    return rows.map((row) => ({
      listId: row.id,
      name: row.name,
      description: row.description,
      ...(row.coverImage != null ? { coverImage: row.coverImage } : {}),
      itemCount: row._count.items,
      ...(includeProgress ? { progress: summarizeMarathonProgress(viewingByList?.get(row.id) ?? []) } : {}),
      ...(includeDuration ? { duration: summarizeMarathonDuration(viewingByList?.get(row.id) ?? []) } : {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  private async findViewingForUser(userId: string): Promise<Map<string, ListItemViewing[]>> {
    const items = await this.prisma.listItem.findMany({
      where: { list: { userId } },
      include: viewingInclude(userId),
    });
    const groups = new Map<string, ListItemViewing[]>();
    for (const item of items) {
      const viewing = toListItemViewing(item);
      const group = groups.get(item.listId);
      if (group) group.push(viewing);
      else groups.set(item.listId, [viewing]);
    }
    return groups;
  }

  /**
   * ADR-0010 "catch P2002" idempotence pattern, position = current max + 1
   * (or 0 for the first item). Enriches the returned record with the show/
   * movie's title/posterPath via a Prisma `include`.
   */
  async createListItem(input: CreateListItemInput): Promise<{ record: ListItemRecord; created: boolean }> {
    const target = await this.resolveTarget(input);
    const position = await this.nextPositionFor(input.listId);
    try {
      const row = await this.prisma.listItem.create({
        data: {
          listId: input.listId,
          ...target,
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
      const existing = await this.findExistingListItem(input.listId, target);
      return { record: existing, created: false };
    }
  }

  private async nextPositionFor(listId: string): Promise<number> {
    const aggregate = await this.prisma.listItem.aggregate({ where: { listId }, _max: { position: true } });
    return (aggregate._max.position ?? -1) + 1;
  }

  private async resolveTarget({ showId, movieId, seasonNumber }: CreateListItemInput): Promise<ListItemTarget> {
    if (showId !== undefined && movieId === undefined) {
      if (seasonNumber === undefined) return { showId };
      const season = await this.prisma.season.findUnique({
        where: { showId_seasonNumber: { showId, seasonNumber } },
        select: { id: true },
      });
      if (!season) throw new ListMediaNotFoundError();
      return { seasonId: season.id };
    }
    if (showId === undefined && movieId !== undefined && seasonNumber === undefined) return { movieId };
    throw new ListItemInvariantViolationError();
  }

  private async findExistingListItem(listId: string, target: ListItemTarget): Promise<ListItemRecord> {
    let where: Prisma.ListItemWhereUniqueInput;
    if ('showId' in target) where = { listId_showId: { listId, showId: target.showId } };
    else if ('movieId' in target) where = { listId_movieId: { listId, movieId: target.movieId } };
    else where = { listId_seasonId: { listId, seasonId: target.seasonId } };
    const row = await this.prisma.listItem.findUniqueOrThrow({
      where,
      include: MEDIA_INCLUDE,
    });
    return this.toListItemRecord(row);
  }

  private toListItemRecord(row: ListItemWithMediaRow): ListItemRecord {
    const item = this.toListItemRow(row);
    return {
      id: row.id,
      listId: row.listId,
      showId: row.showId,
      movieId: row.movieId,
      seasonId: row.seasonId,
      ...(item.seasonNumber !== undefined ? { seasonNumber: item.seasonNumber } : {}),
      frenchTitle: row.frenchTitle,
      position: item.position,
      addedAt: item.addedAt,
      title: item.title,
      posterPath: item.posterPath,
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

  async findListItemsForList(listId: string, userId: string, take?: number): Promise<ListItemRow[]> {
    const rows = await this.prisma.listItem.findMany({
      where: { listId, list: { userId } },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      ...(take === undefined ? {} : { take }),
      include: viewingInclude(userId),
    });
    return rows.map((row) => ({ ...this.toListItemRow(row), viewing: toListItemViewing(row) }));
  }

  private toListItemRow(row: ListItemWithMediaRow): ListItemRow {
    const media = row.season?.show ?? row.show ?? row.movie;
    if (media === null) {
      throw new ListItemInvariantViolationError();
    }
    return {
      itemId: row.id,
      mediaType: row.movieId === null ? 'show' : 'movie',
      tmdbId: media.tmdbId,
      title: media.title,
      ...(row.frenchTitle != null ? { frenchTitle: row.frenchTitle } : {}),
      ...(row.season ? { seasonNumber: row.season.seasonNumber } : {}),
      posterPath: row.season?.posterPath ?? media.posterPath,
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

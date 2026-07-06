import { Injectable, NotImplementedException } from '@nestjs/common';
import { Prisma, PrismaClient, type TrackStatus as PrismaTrackStatus } from '@prisma/client';

import { TrackedItemInvariantViolationError } from '../domain/errors.js';
import type { EpisodeCandidate } from '../domain/next-episode-policy.js';
import type { TrackedItemRecord } from '../application/tracked-item.js';
import type { EpisodeWatchRecord } from '../application/use-cases/mark-episode-watched.use-case.js';
import type { LibraryRow } from '../application/use-cases/list-library.use-case.js';

/**
 * Single Prisma-backed repository for the whole `tracking` module — mirrors
 * `PrismaCatalogCacheRepository`: one infrastructure class implementing the
 * union of every application-layer port referenced across the use-case
 * specs. Every query is explicitly scoped by `userId` where relevant
 * (OWASP A01 isolation) and bulk marking runs inside a single `$transaction`
 * (all-or-nothing — apps/api/test/tracking.integration-spec.ts asserts this
 * against a real Postgres).
 *
 * `status` fields are read/written as plain `string` at this boundary too
 * (cast to Prisma's own `TrackStatus` only where a write requires it) — see
 * `application/tracked-item.ts`'s doc comment for why.
 */

export interface CreateTrackedItemInput {
  userId: string;
  showId?: string;
  movieId?: string;
  status: string;
}

export interface FindLibraryPageInput {
  userId: string;
  status?: string;
  page: number;
  pageSize: number;
}

interface EpisodeWithSeasonRow {
  id: string;
  episodeNumber: number;
  airDate: Date | null;
  title: string | null;
  season: { seasonNumber: number };
}

interface TrackedItemWithMediaRow {
  id: string;
  showId: string | null;
  movieId: string | null;
  status: string;
  updatedAt: Date;
  show: { tmdbId: number; title: string; posterPath: string | null } | null;
  movie: { tmdbId: number; title: string; posterPath: string | null } | null;
}

function toEpisodeCandidate(row: EpisodeWithSeasonRow): EpisodeCandidate {
  return {
    id: row.id,
    seasonNumber: row.season.seasonNumber,
    episodeNumber: row.episodeNumber,
    airDate: row.airDate,
    title: row.title,
  };
}

@Injectable()
export class PrismaTrackingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createTrackedItem(input: CreateTrackedItemInput): Promise<TrackedItemRecord> {
    return this.prisma.trackedItem.create({
      data: {
        userId: input.userId,
        showId: input.showId ?? null,
        movieId: input.movieId ?? null,
        status: input.status as PrismaTrackStatus,
      },
    });
  }

  async findTrackedItemByUserAndShow(userId: string, showId: string): Promise<TrackedItemRecord | null> {
    return this.prisma.trackedItem.findUnique({ where: { userId_showId: { userId, showId } } });
  }

  async findTrackedItemByUserAndMovie(userId: string, movieId: string): Promise<TrackedItemRecord | null> {
    return this.prisma.trackedItem.findUnique({ where: { userId_movieId: { userId, movieId } } });
  }

  /**
   * ADR-0009 layer-3 defense in depth: scoped by `userId` directly in the
   * `where` clause so a cross-user lookup returns `null` at the query level
   * already — `assertOwnedTrackedItem` (layer 4) still runs downstream as a
   * redundant-by-design second check, so "not found" and "not yours" keep
   * mapping to the exact same 404.
   */
  async findTrackedItemById(trackedItemId: string, userId: string): Promise<TrackedItemRecord | null> {
    return this.prisma.trackedItem.findUnique({ where: { id: trackedItemId, userId } });
  }

  async updateTrackedItemStatus(trackedItemId: string, status: string): Promise<TrackedItemRecord> {
    return this.prisma.trackedItem.update({
      where: { id: trackedItemId },
      data: { status: status as PrismaTrackStatus },
    });
  }

  /**
   * Resolves the tmdbId a `TrackedItemResponse` needs but a bare
   * `TrackedItemRecord` doesn't carry (it only has the internal showId/
   * movieId) — used by `TrackingController` to complete the response
   * envelope for routes other than create (which already has the caller's
   * own `tmdbId` on hand from the request body). A single row lookup
   * against the same `shows`/`movies` tables `findLibraryPage` already
   * joins against, not a call into the catalog module.
   */
  async findTrackedItemTmdbId(record: { showId: string | null; movieId: string | null }): Promise<number> {
    if (record.showId !== null) {
      const show = await this.prisma.show.findUniqueOrThrow({
        where: { id: record.showId },
        select: { tmdbId: true },
      });
      return show.tmdbId;
    }
    // review point 4 (invariant guard): the DB CHECK constraint on
    // `tracked_items` (prisma/schema.prisma) makes `movieId === null` here
    // unreachable in practice (showId is already known null) — this guard
    // replaces a silent `record.movieId ?? ''` fallback (which would have
    // looked up a movie by an empty-string id) with an explicit, named
    // failure mapped to a 500 by TrackingErrorFilter.
    if (record.movieId === null) {
      throw new TrackedItemInvariantViolationError();
    }
    const movie = await this.prisma.movie.findUniqueOrThrow({
      where: { id: record.movieId },
      select: { tmdbId: true },
    });
    return movie.tmdbId;
  }

  async deleteTrackedItem(trackedItemId: string): Promise<void> {
    await this.prisma.trackedItem.delete({ where: { id: trackedItemId } });
  }

  /**
   * review point 5: wired into `EpisodeWatchAdminPort` (tracking.module.ts)
   * for a possible future explicit "wipe my history" feature, but
   * `DeleteTrackedItemUseCase` never calls it — `EpisodeWatch` has no FK to
   * `TrackedItem` at the schema level, so this stays structurally
   * unreachable from any route today. Left in place rather than removed:
   * `delete-tracked-item.use-case.spec.ts` locks in the CRITICAL
   * data-retention rule ("should NEVER delete EpisodeWatch history —
   * episodeWatchAdmin.deleteAllForTrackedItem must not be called") BY
   * asserting against this exact port, so deleting the port would mean
   * deleting or rewriting that regression guard — out of scope for a
   * behavior-preserving refactor. Changed from a silent no-op to an
   * explicit NotImplementedException instead: since nothing calls this
   * today, this is a pure implementation-detail change (no observable
   * behavior differs for any current caller), but it means that if a future
   * change ever DOES wire this up, it fails loudly instead of silently
   * doing nothing.
   */
  async deleteAllEpisodeWatchesForTrackedItem(_trackedItemId: string): Promise<void> {
    return Promise.reject(
      new NotImplementedException(
        'Deleting episode watch history for a tracked item is not implemented — EpisodeWatch rows are retained by design.',
      ),
    );
  }

  async findEpisodeById(episodeId: string): Promise<{ id: string } | null> {
    return this.prisma.episode.findUnique({ where: { id: episodeId }, select: { id: true } });
  }

  async markEpisodeWatched(input: {
    userId: string;
    episodeId: string;
    watchedAt: Date;
  }): Promise<EpisodeWatchRecord> {
    const row = await this.prisma.episodeWatch.upsert({
      where: { userId_episodeId: { userId: input.userId, episodeId: input.episodeId } },
      create: { userId: input.userId, episodeId: input.episodeId, watchedAt: input.watchedAt },
      update: { watchedAt: input.watchedAt },
    });
    return { episodeId: row.episodeId, userId: row.userId, watchedAt: row.watchedAt };
  }

  async deleteEpisodeWatch(userId: string, episodeId: string): Promise<void> {
    await this.prisma.episodeWatch.deleteMany({ where: { userId, episodeId } });
  }

  /**
   * review point 3 (perf): a single `createMany` statement instead of N
   * sequential `upsert`s wrapped in `$transaction`. Both callers
   * (MarkSeasonWatchedUseCase, MarkUpToEpisodeUseCase) already filter
   * `episodeIds` down to not-yet-watched episodes via
   * `findWatchedEpisodeIds` before calling this — so every row here is a
   * genuine insert, never an update, and `skipDuplicates: true` only guards
   * the race where a concurrent request marked the same episode watched
   * between that filter and this insert (silently kept, not overwritten;
   * still idempotent from the caller's point of view). A single INSERT
   * statement is atomic in Postgres on its own — a bogus id violating the
   * `episodeId` FK still rolls back the entire batch, so the "no partial
   * application" guarantee `tracking.integration-spec.ts` asserts holds
   * without needing an explicit `$transaction` wrapper.
   */
  async markManyWatched(input: { userId: string; episodeIds: string[]; watchedAt: Date }): Promise<void> {
    if (input.episodeIds.length === 0) {
      return;
    }
    await this.prisma.episodeWatch.createMany({
      data: input.episodeIds.map((episodeId) => ({
        userId: input.userId,
        episodeId,
        watchedAt: input.watchedAt,
      })),
      skipDuplicates: true,
    });
  }

  async findWatchedEpisodeIds(userId: string, showId: string): Promise<Set<string>> {
    const rows = await this.prisma.episodeWatch.findMany({
      where: { userId, episode: { season: { showId } } },
      select: { episodeId: true },
    });
    return new Set(rows.map((row) => row.episodeId));
  }

  async findEpisodesByShowId(showId: string): Promise<EpisodeCandidate[]> {
    const rows = await this.prisma.episode.findMany({
      where: { season: { showId } },
      include: { season: { select: { seasonNumber: true } } },
      orderBy: [{ season: { seasonNumber: 'asc' } }, { episodeNumber: 'asc' }],
    });
    return rows.map((row) => toEpisodeCandidate(row));
  }

  async findEpisodesBySeasonNumber(showId: string, seasonNumber: number): Promise<EpisodeCandidate[]> {
    const rows = await this.prisma.episode.findMany({
      where: { season: { showId, seasonNumber } },
      include: { season: { select: { seasonNumber: true } } },
      orderBy: { episodeNumber: 'asc' },
    });
    return rows.map((row) => toEpisodeCandidate(row));
  }

  async countEpisodesByShowId(showId: string): Promise<number> {
    return this.prisma.episode.count({ where: { season: { showId } } });
  }

  async countWatchedEpisodesByUserAndShow(userId: string, showId: string): Promise<number> {
    return this.prisma.episodeWatch.count({ where: { userId, episode: { season: { showId } } } });
  }

  async findLibraryPage(input: FindLibraryPageInput): Promise<{ items: LibraryRow[]; totalItems: number }> {
    const where = {
      userId: input.userId,
      ...(input.status !== undefined ? { status: input.status as PrismaTrackStatus } : {}),
    };
    const [totalItems, rows] = await Promise.all([
      this.prisma.trackedItem.count({ where }),
      this.prisma.trackedItem.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
        include: {
          show: { select: { tmdbId: true, title: true, posterPath: true } },
          movie: { select: { tmdbId: true, title: true, posterPath: true } },
        },
      }),
    ]);
    const showIds = rows.map((row) => row.showId).filter((id): id is string => id !== null);
    const [episodeCounts, watchedCounts] = await Promise.all([
      this.fetchEpisodeCounts(showIds),
      this.fetchWatchedCounts(input.userId, showIds),
    ]);
    return { totalItems, items: rows.map((row) => this.toLibraryRow(row, episodeCounts, watchedCounts)) };
  }

  private async fetchEpisodeCounts(showIds: string[]): Promise<Map<string, number>> {
    if (showIds.length === 0) {
      return new Map();
    }
    const rows = await this.prisma.$queryRaw<Array<{ show_id: string; count: bigint }>>(
      Prisma.sql`SELECT s.show_id::text AS show_id, COUNT(e.id) AS count
                 FROM seasons s
                 JOIN episodes e ON e.season_id = s.id
                 WHERE s.show_id::text IN (${Prisma.join(showIds)})
                 GROUP BY s.show_id`,
    );
    return new Map(rows.map((row) => [row.show_id, Number(row.count)]));
  }

  private async fetchWatchedCounts(userId: string, showIds: string[]): Promise<Map<string, number>> {
    if (showIds.length === 0) {
      return new Map();
    }
    const rows = await this.prisma.$queryRaw<Array<{ show_id: string; count: bigint }>>(
      Prisma.sql`SELECT s.show_id::text AS show_id, COUNT(ew.id) AS count
                 FROM episode_watches ew
                 JOIN episodes e ON e.id = ew.episode_id
                 JOIN seasons s ON s.id = e.season_id
                 WHERE ew.user_id::text = ${userId} AND s.show_id::text IN (${Prisma.join(showIds)})
                 GROUP BY s.show_id`,
    );
    return new Map(rows.map((row) => [row.show_id, Number(row.count)]));
  }

  private toLibraryRow(
    row: TrackedItemWithMediaRow,
    episodeCounts: Map<string, number>,
    watchedCounts: Map<string, number>,
  ): LibraryRow {
    const media = row.show ?? row.movie;
    if (media === null) {
      throw new Error('TrackedItem row has neither a show nor a movie relation.');
    }
    const showId = row.showId;
    return {
      trackedItemId: row.id,
      mediaType: showId !== null ? 'show' : 'movie',
      tmdbId: media.tmdbId,
      title: media.title,
      posterPath: media.posterPath,
      status: row.status,
      watchedEpisodes: showId !== null ? watchedCounts.get(showId) ?? 0 : null,
      totalEpisodes: showId !== null ? episodeCounts.get(showId) ?? 0 : null,
      updatedAt: row.updatedAt,
    };
  }
}

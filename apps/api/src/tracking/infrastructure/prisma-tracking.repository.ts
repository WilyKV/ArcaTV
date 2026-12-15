import { Injectable, NotImplementedException } from '@nestjs/common';
import { Prisma, PrismaClient, type TrackStatus as PrismaTrackStatus } from '@prisma/client';
import type { LibrarySort, LibrarySortOrder } from '@arcatv/shared';

import { TrackedItemInvariantViolationError } from '../domain/errors.js';
import type { EpisodeCandidate } from '../domain/next-episode-policy.js';
import type { TrackedItemRecord } from '../application/tracked-item.js';
import type { EpisodeWatchRecord } from '../application/use-cases/mark-episode-watched.use-case.js';
import type { LibraryRow } from '../application/use-cases/list-library.use-case.js';
import type { RawStats } from '../application/use-cases/get-stats.use-case.js';
import type { UpcomingEpisode } from '../application/use-cases/get-upcoming-episodes.use-case.js';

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

/**
 * `sort`/`order` are OPTIONAL here (unlike `ListLibraryReaderPort.findPage`'s
 * REQUIRED `sort`/`order`) so this method stays independently callable — as
 * apps/api/test/tracking.integration-spec.ts does throughout, never passing
 * either — defaulting internally to 'updatedAt'/'desc' when omitted, exactly
 * like `ListLibraryUseCase.execute` already does before it ever reaches here.
 */
export interface FindLibraryPageInput {
  userId: string;
  status?: string;
  search?: string;
  mediaType?: 'show' | 'movie';
  ratingMin?: number;
  sort?: LibrarySort;
  order?: LibrarySortOrder;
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

/**
 * Shape of a raw SQL row from `findLibraryPage`'s query — column names are
 * aliased with double-quoted camelCase in the SQL itself, so `$queryRaw`
 * returns them already camelCased (no snake_case parsing needed here).
 * `effectiveStatus` is used ONLY inside the SQL's own WHERE/ORDER BY — it is
 * deliberately NOT surfaced on `LibraryRow` (which keeps the raw, persisted
 * `status` only); `ListLibraryUseCase` independently re-derives
 * `effectiveStatus` via the `deriveEffectiveStatus` policy from `LibraryRow`,
 * so the two encodings never share state, only intent (see this file's
 * `LIBRARY_EFFECTIVE_STATUS_CASE_SQL` constant next to the policy import).
 */
interface LibraryQueryRow {
  trackedItemId: string;
  mediaType: 'show' | 'movie';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  status: string;
  totalEpisodes: number | null;
  watchedEpisodes: number | null;
  rating: number | null;
  updatedAt: Date;
  effectiveStatus: string;
  progressPercent: number | null;
}

/**
 * review M1 finding ("wildcards LIKE non échappés"): `%`, `_` and `\` inside a
 * user-supplied search term are LIKE metacharacters (wildcard-any,
 * wildcard-single-char, escape-introducer) — neutralized here by prefixing
 * each with the escape character `\`, paired with an explicit
 * `ESCAPE '\'` clause at the call site. Order matters: `\` must be escaped
 * FIRST, otherwise the `\%`/`\_` sequences produced by the following two
 * replacements would themselves get doubled.
 */
function escapeLike(term: string): string {
  return term.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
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

  /** Bulk-remove the caller's watch marks for several episodes (inverse of markManyWatched). */
  async deleteManyWatched(input: { userId: string; episodeIds: string[] }): Promise<void> {
    await this.prisma.episodeWatch.deleteMany({
      where: { userId: input.userId, episodeId: { in: input.episodeIds } },
    });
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

  async findShowIdByTmdbId(tmdbId: number): Promise<string | null> {
    const show = await this.prisma.show.findUnique({ where: { tmdbId }, select: { id: true } });
    return show?.id ?? null;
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

  async setSeasonIgnored(userId: string, id: string, season: number, ignored: boolean): Promise<boolean> {
    // Change one season atomically, even when two devices update different seasons.
    const count = await this.prisma.$executeRaw`
      UPDATE tracked_items ti
      SET ignored_seasons = CASE
        WHEN ${ignored} THEN array_append(array_remove(ignored_seasons, ${season}::int), ${season}::int)
        ELSE array_remove(ignored_seasons, ${season}::int)
      END, updated_at = NOW()
      WHERE ti.id = ${id}::uuid AND ti.user_id = ${userId}::uuid
        AND EXISTS (SELECT 1 FROM seasons s WHERE s.show_id = ti.show_id AND s.season_number = ${season})
    `;
    return count === 1;
  }

  async countEpisodesByShowId(showId: string, ignored: number[] = []): Promise<number> {
    return this.prisma.episode.count({ where: { season: { showId, seasonNumber: { notIn: ignored } } } });
  }

  async countWatchedEpisodesByUserAndShow(userId: string, showId: string, ignored: number[] = []): Promise<number> {
    return this.prisma.episodeWatch.count({ where: { userId, episode: { season: { showId, seasonNumber: { notIn: ignored } } } } });
  }

  /**
   * Daily-challenges source: this user's episode-watch count and summed runtime
   * SINCE `since` (the start of their local day, supplied by the client so
   * "today" is timezone-correct). One indexed query over `episode_watches`
   * (user_id + watched_at), joined to `episodes` only for the runtime sum.
   */
  async readTodayActivity(userId: string, since: Date): Promise<{ episodesToday: number; minutesToday: number }> {
    const rows = await this.prisma.$queryRaw<Array<{ episodesToday: number; minutesToday: number }>>(Prisma.sql`
      SELECT
        COUNT(*)::int AS "episodesToday",
        COALESCE(SUM(COALESCE(e.runtime_minutes, 0)), 0)::int AS "minutesToday"
      FROM episode_watches ew
      JOIN episodes e ON e.id = ew.episode_id
      WHERE ew.user_id = ${userId}::uuid AND ew.watched_at >= ${since}
    `);
    return rows[0] ?? { episodesToday: 0, minutesToday: 0 };
  }

  /**
   * Library overhaul v2 (L3): a single WITH-CTE computes, per tracked item —
   * in ONE place, reused by both the COUNT and the paged SELECT below — the
   * derived episode totals/watched counts (`show_totals`/`show_watched`,
   * scoped to only this user's tracked shows, never the whole catalog), the
   * user's rating via a LEFT JOIN on `ratings` (ARCHITECTURE DECISION: rating
   * is DERIVED from the Ratings module's own table, never denormalized onto
   * `tracked_items` — a show-level rating is `ratings.show_id`, a
   * movie-level rating is `ratings.movie_id`, mutually exclusive by a DB
   * CHECK constraint), and `effectiveStatus` via the EXACT SAME 6-branch CASE
   * ladder as `deriveEffectiveStatus` (../domain/derive-effective-status.
   * policy.ts) — asserted at the SQL level by
   * tracking.integration-spec.ts's "effective-status filtering parity"
   * describe block. `effectiveStatus` is used ONLY to filter/sort here; the
   * row mapped back out keeps the RAW, persisted `status` — this use-case
   * re-derives `effectiveStatus` independently via the same TS policy.
   * Exactly 2 raw queries total regardless of page size (COUNT + SELECT),
   * comfortably within the "no N+1" bound the integration suite asserts.
   */
  async findLibraryPage(input: FindLibraryPageInput): Promise<{ items: LibraryRow[]; totalItems: number }> {
    const sort = input.sort ?? 'updatedAt';
    const order = input.order ?? 'desc';
    const cte = this.buildLibraryCte(input.userId);
    const whereSql = this.buildLibraryWhere(input);
    const orderBySql = orderByClauseFor(sort, order);
    const offset = (input.page - 1) * input.pageSize;

    const [countRows, rows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ count: number }>>(
        Prisma.sql`${cte} SELECT COUNT(*)::int AS count FROM base ${whereSql}`,
      ),
      this.prisma.$queryRaw<LibraryQueryRow[]>(
        Prisma.sql`${cte} SELECT * FROM base ${whereSql} ORDER BY ${orderBySql} LIMIT ${input.pageSize} OFFSET ${offset}`,
      ),
    ]);

    return { totalItems: countRows[0]?.count ?? 0, items: rows.map((row) => toLibraryRow(row)) };
  }

  private buildLibraryCte(userId: string): Prisma.Sql {
    return Prisma.sql`
      WITH user_tracked AS (
        SELECT id, user_id, show_id, movie_id, status, created_at, updated_at, ignored_seasons
        FROM tracked_items
        WHERE user_id = ${userId}::uuid
      ),
      show_totals AS (
        SELECT s.show_id AS show_id, COUNT(e.id)::int AS total_episodes
        FROM seasons s
        JOIN episodes e ON e.season_id = s.id
        JOIN user_tracked ut ON ut.show_id = s.show_id
        WHERE s.season_number <> ALL(ut.ignored_seasons)
        GROUP BY s.show_id
      ),
      show_watched AS (
        SELECT s.show_id AS show_id, COUNT(ew.id)::int AS watched_episodes
        FROM episode_watches ew
        JOIN episodes e ON e.id = ew.episode_id
        JOIN seasons s ON s.id = e.season_id
        JOIN user_tracked ut ON ut.show_id = s.show_id AND ut.user_id = ew.user_id
        WHERE s.season_number <> ALL(ut.ignored_seasons)
        GROUP BY s.show_id
      ),
      base AS (
        SELECT
          ti.id AS "trackedItemId",
          CASE WHEN ti.show_id IS NOT NULL THEN 'show' ELSE 'movie' END AS "mediaType",
          COALESCE(sh.tmdb_id, mv.tmdb_id) AS "tmdbId",
          COALESCE(sh.title, mv.title) AS "title",
          COALESCE(sh.poster_path, mv.poster_path) AS "posterPath",
          ti.status::text AS "status",
          CASE WHEN ti.show_id IS NOT NULL THEN COALESCE(st.total_episodes, 0) ELSE NULL END AS "totalEpisodes",
          CASE WHEN ti.show_id IS NOT NULL THEN COALESCE(sw.watched_episodes, 0) ELSE NULL END AS "watchedEpisodes",
          r.score AS "rating",
          ti.updated_at AS "updatedAt",
          ti.created_at AS "createdAt",
          CASE
            WHEN ti.show_id IS NULL THEN ti.status::text
            WHEN COALESCE(st.total_episodes, 0) = 0 THEN ti.status::text
            WHEN ti.status::text IN ('PAUSED', 'DROPPED') THEN ti.status::text
            WHEN COALESCE(sw.watched_episodes, 0) = 0 THEN 'PLANNED'
            WHEN COALESCE(sw.watched_episodes, 0) >= COALESCE(st.total_episodes, 0) THEN 'COMPLETED'
            ELSE 'WATCHING'
          END AS "effectiveStatus",
          CASE
            WHEN ti.show_id IS NULL THEN NULL
            WHEN COALESCE(st.total_episodes, 0) = 0 THEN NULL
            ELSE ROUND(COALESCE(sw.watched_episodes, 0)::numeric / st.total_episodes::numeric * 100, 2)
          END AS "progressPercent"
        FROM user_tracked ti
        LEFT JOIN shows sh ON sh.id = ti.show_id
        LEFT JOIN movies mv ON mv.id = ti.movie_id
        LEFT JOIN show_totals st ON st.show_id = ti.show_id
        LEFT JOIN show_watched sw ON sw.show_id = ti.show_id
        LEFT JOIN ratings r
          ON r.user_id = ti.user_id
         AND ((ti.show_id IS NOT NULL AND r.show_id = ti.show_id)
           OR (ti.movie_id IS NOT NULL AND r.movie_id = ti.movie_id))
      )
    `;
  }

  private buildLibraryWhere(input: FindLibraryPageInput): Prisma.Sql {
    const filters: Prisma.Sql[] = [];
    if (input.status !== undefined) {
      filters.push(Prisma.sql`"effectiveStatus" = ${input.status}`);
    }
    if (input.mediaType !== undefined) {
      filters.push(Prisma.sql`"mediaType" = ${input.mediaType}`);
    }
    if (input.search !== undefined) {
      filters.push(Prisma.sql`"title" ILIKE ${`%${escapeLike(input.search)}%`} ESCAPE '\\'`);
    }
    if (input.ratingMin !== undefined) {
      filters.push(Prisma.sql`"rating" >= ${input.ratingMin}`);
    }
    return filters.length > 0 ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
  }

  /**
   * E6 tranche 1 (`GET /tracking/stats`): one query, two independent
   * aggregate CTEs (episode-watch stats, completed-movie stats) cross-joined
   * together — each CTE has no GROUP BY, so it always yields exactly one row,
   * even for a caller with zero matching rows (the all-zero-stats case),
   * meaning the final SELECT always returns exactly one row too. Mirrors
   * `findLibraryPage`'s "single CTE query" style; no N+1 regardless of how
   * many shows/episodes/movies the caller has.
   */
  async readStats(userId: string): Promise<RawStats> {
    const rows = await this.prisma.$queryRaw<RawStats[]>(Prisma.sql`
      WITH episode_stats AS (
        SELECT
          COUNT(*)::int AS "watchedEpisodeCount",
          COUNT(DISTINCT s.show_id)::int AS "watchedShowCount",
          COALESCE(SUM(COALESCE(e.runtime_minutes, 0)), 0)::int AS "episodesRuntimeMinutes"
        FROM episode_watches ew
        JOIN episodes e ON e.id = ew.episode_id
        JOIN seasons s ON s.id = e.season_id
        WHERE ew.user_id = ${userId}::uuid
      ),
      movie_stats AS (
        SELECT
          COUNT(*)::int AS "watchedMovieCount",
          COALESCE(SUM(COALESCE(m.runtime_minutes, 0)), 0)::int AS "moviesRuntimeMinutes"
        FROM tracked_items ti
        JOIN movies m ON m.id = ti.movie_id
        WHERE ti.user_id = ${userId}::uuid AND ti.movie_id IS NOT NULL AND ti.status = 'COMPLETED'
      )
      SELECT
        episode_stats."watchedEpisodeCount",
        episode_stats."watchedShowCount",
        movie_stats."watchedMovieCount",
        episode_stats."episodesRuntimeMinutes",
        movie_stats."moviesRuntimeMinutes"
      FROM episode_stats, movie_stats
    `);
    return (
      rows[0] ?? {
        watchedEpisodeCount: 0,
        watchedShowCount: 0,
        watchedMovieCount: 0,
        episodesRuntimeMinutes: 0,
        moviesRuntimeMinutes: 0,
      }
    );
  }

  /**
   * Backs `GetUpcomingEpisodesUseCase` (E4 — "À venir" calendar). Every
   * today-or-later episode of every show this user tracks with a status OTHER
   * than DROPPED, in one bounded SQL read (no N+1). `from` is compared as a
   * DATE (`e.air_date >= ${from}::date`) so an episode airing today is
   * included regardless of the caller's wall-clock time; `air_date` is a
   * `@db.Date`, so `airDate` comes back as a `Date`. Ordering matches the
   * contract's documented calendar order: soonest first, then a stable
   * show-title / season / episode tiebreak. `LIMIT` is a bound integer from
   * the validated query (never caller-controlled SQL). Scoped by `user_id`
   * (ADR-0009) — a movie TrackedItem has no episodes and can never appear.
   */
  async findUpcomingEpisodes(input: { userId: string; from: Date; limit: number }): Promise<UpcomingEpisode[]> {
    return this.prisma.$queryRaw<UpcomingEpisode[]>(Prisma.sql`
      SELECT
        sh.tmdb_id AS "showTmdbId",
        sh.title AS "showTitle",
        sh.poster_path AS "posterPath",
        e.id AS "episodeId",
        se.season_number AS "seasonNumber",
        e.episode_number AS "episodeNumber",
        e.title AS "title",
        e.air_date AS "airDate"
      FROM tracked_items ti
      JOIN shows sh ON sh.id = ti.show_id
      JOIN seasons se ON se.show_id = sh.id
      JOIN episodes e ON e.season_id = se.id
      WHERE ti.user_id = ${input.userId}::uuid
        AND ti.show_id IS NOT NULL
        AND ti.status <> 'DROPPED'
        AND se.season_number <> ALL(ti.ignored_seasons)
        AND e.air_date IS NOT NULL
        AND e.air_date >= ${input.from}::date
      ORDER BY e.air_date ASC, sh.title ASC, se.season_number ASC, e.episode_number ASC
      LIMIT ${input.limit}
    `);
  }
}

/** Internal, closed switch — never interpolates caller-supplied strings into raw SQL identifiers. */
function orderByClauseFor(sort: LibrarySort, order: LibrarySortOrder): Prisma.Sql {
  const direction = order === 'asc' ? 'ASC' : 'DESC';
  switch (sort) {
    case 'title':
      return Prisma.raw(`"title" ${direction}, "trackedItemId" ASC`);
    case 'rating':
      return Prisma.raw(`"rating" ${direction} NULLS LAST, "trackedItemId" ASC`);
    case 'progress':
      return Prisma.raw(`"progressPercent" ${direction} NULLS LAST, "trackedItemId" ASC`);
    case 'addedAt':
      return Prisma.raw(`"createdAt" ${direction}, "trackedItemId" ASC`);
    case 'updatedAt':
    default:
      return Prisma.raw(`"updatedAt" ${direction}, "trackedItemId" ASC`);
  }
}

function toLibraryRow(row: LibraryQueryRow): LibraryRow {
  return {
    trackedItemId: row.trackedItemId,
    mediaType: row.mediaType,
    tmdbId: row.tmdbId,
    title: row.title,
    posterPath: row.posterPath,
    status: row.status,
    watchedEpisodes: row.watchedEpisodes,
    totalEpisodes: row.totalEpisodes,
    rating: row.rating,
    updatedAt: row.updatedAt,
  };
}

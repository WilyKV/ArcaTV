import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { RatingTargetType } from '@bingelog/shared';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import { ratingTargetTypeOf, type RatingRecord } from '../application/rating-record.js';
import type { RatingRow } from '../application/use-cases/list-ratings.use-case.js';

/**
 * Single Prisma-backed repository for the whole `ratings` module — mirrors
 * `PrismaTrackingRepository`/`PrismaFavoritesRepository`. Every query is
 * explicitly scoped by `userId` where relevant (OWASP A01 isolation,
 * ADR-0009). `upsertFor*` is a real Prisma `upsert` keyed on the relevant
 * compound unique index (`userId_showId` / `userId_seasonId` /
 * `userId_episodeId` / `userId_movieId`), NOT a catch-P2002 fallback —
 * ratings explicitly has an "update" concept (re-rating), unlike favorites.
 */

const TARGET_INCLUDE = {
  show: { select: { tmdbId: true } },
  movie: { select: { tmdbId: true } },
  season: { select: { seasonNumber: true, show: { select: { tmdbId: true } } } },
  episode: {
    select: {
      episodeNumber: true,
      season: { select: { seasonNumber: true, show: { select: { tmdbId: true } } } },
    },
  },
} satisfies Prisma.RatingInclude;

type RatingRowWithTarget = Prisma.RatingGetPayload<{ include: typeof TARGET_INCLUDE }>;

function toRatingRecord(row: RatingRowWithTarget): RatingRecord {
  const base: RatingRecord = {
    id: row.id,
    userId: row.userId,
    showId: row.showId,
    seasonId: row.seasonId,
    episodeId: row.episodeId,
    movieId: row.movieId,
    score: row.score,
    comment: row.comment,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  if (row.show !== null) {
    return { ...base, tmdbId: row.show.tmdbId };
  }
  if (row.movie !== null) {
    return { ...base, tmdbId: row.movie.tmdbId };
  }
  if (row.season !== null) {
    return { ...base, showTmdbId: row.season.show.tmdbId, seasonNumber: row.season.seasonNumber };
  }
  if (row.episode !== null) {
    return {
      ...base,
      showTmdbId: row.episode.season.show.tmdbId,
      seasonNumber: row.episode.season.seasonNumber,
      episodeNumber: row.episode.episodeNumber,
    };
  }
  return base;
}

function toRatingRow(row: RatingRowWithTarget): RatingRow {
  const record = toRatingRecord(row);
  return {
    id: record.id,
    targetType: ratingTargetTypeOf(record),
    score: record.score,
    comment: record.comment,
    updatedAt: record.updatedAt,
    createdAt: record.createdAt,
    ...(record.tmdbId !== undefined ? { tmdbId: record.tmdbId } : {}),
    ...(record.showTmdbId !== undefined ? { showTmdbId: record.showTmdbId } : {}),
    ...(record.seasonNumber !== undefined ? { seasonNumber: record.seasonNumber } : {}),
    ...(record.episodeNumber !== undefined ? { episodeNumber: record.episodeNumber } : {}),
  };
}

function targetTypeWhere(targetType?: RatingTargetType): Prisma.RatingWhereInput {
  switch (targetType) {
    case 'show':
      return { showId: { not: null } };
    case 'season':
      return { seasonId: { not: null } };
    case 'episode':
      return { episodeId: { not: null } };
    case 'movie':
      return { movieId: { not: null } };
    default:
      return {};
  }
}

@Injectable()
export class PrismaRatingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertForShow(input: {
    userId: string;
    showId: string;
    score: number;
    comment: string | null;
  }): Promise<{ record: RatingRecord; created: boolean }> {
    const where = { userId_showId: { userId: input.userId, showId: input.showId } };
    const existing = await this.prisma.rating.findUnique({ where });
    const row = await this.prisma.rating.upsert({
      where,
      create: { userId: input.userId, showId: input.showId, score: input.score, comment: input.comment },
      update: { score: input.score, comment: input.comment },
      include: TARGET_INCLUDE,
    });
    return { record: toRatingRecord(row), created: existing === null };
  }

  async upsertForSeason(input: {
    userId: string;
    seasonId: string;
    score: number;
    comment: string | null;
  }): Promise<{ record: RatingRecord; created: boolean }> {
    const where = { userId_seasonId: { userId: input.userId, seasonId: input.seasonId } };
    const existing = await this.prisma.rating.findUnique({ where });
    const row = await this.prisma.rating.upsert({
      where,
      create: { userId: input.userId, seasonId: input.seasonId, score: input.score, comment: input.comment },
      update: { score: input.score, comment: input.comment },
      include: TARGET_INCLUDE,
    });
    return { record: toRatingRecord(row), created: existing === null };
  }

  async upsertForEpisode(input: {
    userId: string;
    episodeId: string;
    score: number;
    comment: string | null;
  }): Promise<{ record: RatingRecord; created: boolean }> {
    const where = { userId_episodeId: { userId: input.userId, episodeId: input.episodeId } };
    const existing = await this.prisma.rating.findUnique({ where });
    const row = await this.prisma.rating.upsert({
      where,
      create: { userId: input.userId, episodeId: input.episodeId, score: input.score, comment: input.comment },
      update: { score: input.score, comment: input.comment },
      include: TARGET_INCLUDE,
    });
    return { record: toRatingRecord(row), created: existing === null };
  }

  async upsertForMovie(input: {
    userId: string;
    movieId: string;
    score: number;
    comment: string | null;
  }): Promise<{ record: RatingRecord; created: boolean }> {
    const where = { userId_movieId: { userId: input.userId, movieId: input.movieId } };
    const existing = await this.prisma.rating.findUnique({ where });
    const row = await this.prisma.rating.upsert({
      where,
      create: { userId: input.userId, movieId: input.movieId, score: input.score, comment: input.comment },
      update: { score: input.score, comment: input.comment },
      include: TARGET_INCLUDE,
    });
    return { record: toRatingRecord(row), created: existing === null };
  }

  /**
   * ADR-0009 layer-3 defense in depth: scoped by `userId` directly in the
   * `where` clause so a cross-user lookup returns `null` at the query level
   * already — `assertOwnedRating` (layer 4) still runs downstream.
   */
  async findById(ratingId: string, userId: string): Promise<RatingRecord | null> {
    const row = await this.prisma.rating.findUnique({
      where: { id: ratingId, userId },
      include: TARGET_INCLUDE,
    });
    return row === null ? null : toRatingRecord(row);
  }

  async findByUserAndShow(userId: string, showId: string): Promise<RatingRecord | null> {
    const row = await this.prisma.rating.findUnique({
      where: { userId_showId: { userId, showId } },
      include: TARGET_INCLUDE,
    });
    return row === null ? null : toRatingRecord(row);
  }

  async findByUserAndSeason(userId: string, seasonId: string): Promise<RatingRecord | null> {
    const row = await this.prisma.rating.findUnique({
      where: { userId_seasonId: { userId, seasonId } },
      include: TARGET_INCLUDE,
    });
    return row === null ? null : toRatingRecord(row);
  }

  async findByUserAndEpisode(userId: string, episodeId: string): Promise<RatingRecord | null> {
    const row = await this.prisma.rating.findUnique({
      where: { userId_episodeId: { userId, episodeId } },
      include: TARGET_INCLUDE,
    });
    return row === null ? null : toRatingRecord(row);
  }

  async findByUserAndMovie(userId: string, movieId: string): Promise<RatingRecord | null> {
    const row = await this.prisma.rating.findUnique({
      where: { userId_movieId: { userId, movieId } },
      include: TARGET_INCLUDE,
    });
    return row === null ? null : toRatingRecord(row);
  }

  async delete(ratingId: string): Promise<void> {
    await this.prisma.rating.delete({ where: { id: ratingId } });
  }

  async findPage(input: {
    userId: string;
    targetType?: RatingTargetType;
    page: number;
    pageSize: number;
  }): Promise<{ items: RatingRow[]; totalItems: number }> {
    const where: Prisma.RatingWhereInput = { userId: input.userId, ...targetTypeWhere(input.targetType) };
    const [rows, totalItems] = await Promise.all([
      this.prisma.rating.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
        include: TARGET_INCLUDE,
      }),
      this.prisma.rating.count({ where }),
    ]);
    return { items: rows.map((row) => toRatingRow(row)), totalItems };
  }
}

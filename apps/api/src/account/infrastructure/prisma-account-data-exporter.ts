import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  AccountExport,
  AccountExportListItem,
  AccountExportRating,
  RatingTarget,
} from '@bingelog/shared';

import { PrismaService } from '../../common/prisma/prisma.service.js';
import { UserNotFoundError } from '../domain/errors.js';
import type { AccountDataExporterPort } from '../application/use-cases/export-account-data.use-case.js';

/**
 * Prisma-backed implementation of `AccountDataExporterPort`
 * (GET /api/v1/auth/me/export — Module D / RGPD, right to data portability).
 * Every query is explicitly scoped by `userId` (ADR-0009 isolation) and
 * reconstructs each polymorphic TMDB identity via its catalog relations —
 * mirrors `PrismaRatingsRepository`'s `TARGET_INCLUDE` + `toRatingRecord`
 * pattern (apps/api/src/ratings/infrastructure/prisma-ratings.repository.ts).
 * Never selects/exposes an internal field (passwordHash, tokens, lockout
 * bookkeeping, or any resource's own id) — only TMDB identities and domain
 * fields ever reach the wire shape.
 */

const RATING_TARGET_INCLUDE = {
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

type RatingRowWithTarget = Prisma.RatingGetPayload<{ include: typeof RATING_TARGET_INCLUDE }>;

function toRatingTarget(row: RatingRowWithTarget): RatingTarget {
  if (row.show !== null) {
    return { targetType: 'show', tmdbId: row.show.tmdbId };
  }
  if (row.movie !== null) {
    return { targetType: 'movie', tmdbId: row.movie.tmdbId };
  }
  if (row.season !== null) {
    return { targetType: 'season', showTmdbId: row.season.show.tmdbId, seasonNumber: row.season.seasonNumber };
  }
  if (row.episode !== null) {
    return {
      targetType: 'episode',
      showTmdbId: row.episode.season.show.tmdbId,
      seasonNumber: row.episode.season.seasonNumber,
      episodeNumber: row.episode.episodeNumber,
    };
  }
  throw new Error('Rating row has no target (show/movie/season/episode all null).');
}

function toRatingExport(row: RatingRowWithTarget): AccountExportRating {
  return {
    target: toRatingTarget(row),
    score: row.score,
    comment: row.comment,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class PrismaAccountDataExporter implements AccountDataExporterPort {
  constructor(private readonly prisma: PrismaService) {}

  async exportForUser(userId: string): Promise<AccountExport> {
    const [account, trackedItems, watchedEpisodes, ratings, favorites, lists] = await Promise.all([
      this.exportAccount(userId),
      this.exportTrackedItems(userId),
      this.exportWatchedEpisodes(userId),
      this.exportRatings(userId),
      this.exportFavorites(userId),
      this.exportLists(userId),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      account,
      trackedItems,
      watchedEpisodes,
      ratings,
      favorites,
      lists,
    };
  }

  private async exportAccount(userId: string): Promise<AccountExport['account']> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (user === null || user.deletedAt !== null) {
      throw new UserNotFoundError();
    }

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private async exportTrackedItems(userId: string): Promise<AccountExport['trackedItems']> {
    const rows = await this.prisma.trackedItem.findMany({
      where: { userId },
      include: { show: { select: { tmdbId: true } }, movie: { select: { tmdbId: true } } },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => ({
      mediaType: row.show !== null ? ('show' as const) : ('movie' as const),
      tmdbId: (row.show?.tmdbId ?? row.movie?.tmdbId) as number,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  private async exportWatchedEpisodes(userId: string): Promise<AccountExport['watchedEpisodes']> {
    const rows = await this.prisma.episodeWatch.findMany({
      where: { userId },
      include: { episode: { include: { season: { include: { show: true } } } } },
      orderBy: { watchedAt: 'asc' },
    });

    return rows.map((row) => ({
      showTmdbId: row.episode.season.show.tmdbId,
      seasonNumber: row.episode.season.seasonNumber,
      episodeNumber: row.episode.episodeNumber,
      watchedAt: row.watchedAt.toISOString(),
    }));
  }

  private async exportRatings(userId: string): Promise<AccountExport['ratings']> {
    const rows = await this.prisma.rating.findMany({
      where: { userId },
      include: RATING_TARGET_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => toRatingExport(row));
  }

  private async exportFavorites(userId: string): Promise<AccountExport['favorites']> {
    const rows = await this.prisma.favorite.findMany({
      where: { userId },
      include: { show: { select: { tmdbId: true } }, movie: { select: { tmdbId: true } } },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => ({
      mediaType: row.show !== null ? ('show' as const) : ('movie' as const),
      tmdbId: (row.show?.tmdbId ?? row.movie?.tmdbId) as number,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  private async exportLists(userId: string): Promise<AccountExport['lists']> {
    const rows = await this.prisma.list.findMany({
      where: { userId },
      include: {
        items: {
          include: {
            show: { select: { tmdbId: true } },
            movie: { select: { tmdbId: true } },
          },
          orderBy: { position: 'asc' },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => ({
      name: row.name,
      description: row.description,
      createdAt: row.createdAt.toISOString(),
      items: row.items.map((item): AccountExportListItem => ({
        mediaType: item.show !== null ? ('show' as const) : ('movie' as const),
        tmdbId: (item.show?.tmdbId ?? item.movie?.tmdbId) as number,
        position: item.position,
      })),
    }));
  }
}

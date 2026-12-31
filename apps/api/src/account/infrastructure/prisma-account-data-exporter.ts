import { Injectable } from '@nestjs/common';
import { assistantAccessSchema, sharedMarathonSchema } from '@arcatv/shared';
import type { Prisma } from '@prisma/client';
import type {
  AccountExport,
  AccountExportListItem,
  AccountExportRating,
  RatingTarget,
} from '@arcatv/shared';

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
    const [account, trackedItems, watchedEpisodes, ratings, favorites, lists, comments, outgoingFollows, imports, assistantTokens, assistantConnections, shares] = await Promise.all([
      this.exportAccount(userId),
      this.exportTrackedItems(userId),
      this.exportWatchedEpisodes(userId),
      this.exportRatings(userId),
      this.exportFavorites(userId),
      this.exportLists(userId),
      this.exportComments(userId),
      this.exportFollows(userId),
      this.exportImports(userId),
      this.prisma.assistantToken.findMany({
        where: { userId },
        select: { label: true, access: true, createdAt: true, expiresAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.assistantOAuthGrant.findMany({
        where: { userId },
        select: { client: { select: { name: true } }, access: true, createdAt: true, expiresAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.marathonShare.findMany({ where: { userId }, select: { snapshot: true } }),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      account,
      trackedItems,
      watchedEpisodes,
      ratings,
      favorites,
      lists,
      ...(shares.length === 0 ? {} : { sharedMarathons: shares.map(({ snapshot }) => sharedMarathonSchema.parse(snapshot)) }),
      comments,
      outgoingFollows,
      imports,
      ...(assistantTokens.length === 0 ? {} : {
        assistantTokens: assistantTokens.map(({ label, access, createdAt, expiresAt }) => ({
          label, access: assistantAccessSchema.parse(access),
          createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString(),
        })),
      }),
      ...(assistantConnections.length === 0 ? {} : {
        assistantConnections: assistantConnections.map(({ client, access, createdAt, expiresAt }) => ({
          label: client.name, access: assistantAccessSchema.parse(access),
          createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString(),
        })),
      }),
    };
  }

  private async exportAccount(userId: string): Promise<AccountExport['account']> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: {
      id: true, email: true, displayName: true, createdAt: true, deletedAt: true,
      bannerMediaType: true, bannerTmdbId: true,
    } });
    if (user === null || user.deletedAt !== null) {
      throw new UserNotFoundError();
    }

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt.toISOString(),
      banner: user.bannerTmdbId !== null && (user.bannerMediaType === 'show' || user.bannerMediaType === 'movie')
        ? { mediaType: user.bannerMediaType, tmdbId: user.bannerTmdbId }
        : null,
    };
  }

  private async exportComments(userId: string): Promise<NonNullable<AccountExport['comments']>> {
    const rows = await this.prisma.comment.findMany({
      where: { userId },
      select: { mediaType: true, tmdbId: true, body: true, createdAt: true, updatedAt: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.flatMap(({ mediaType, tmdbId, body, createdAt, updatedAt }) =>
      mediaType === 'show' || mediaType === 'movie'
        ? [{ mediaType, tmdbId, body, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() }]
        : []);
  }

  private async exportFollows(userId: string): Promise<NonNullable<AccountExport['outgoingFollows']>> {
    const rows = await this.prisma.follow.findMany({
      where: { followerId: userId, following: { deletedAt: null } },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true, following: { select: { displayName: true } } },
    });
    return rows.map(({ following, createdAt }) => ({ displayName: following.displayName, createdAt: createdAt.toISOString() }));
  }

  private async exportImports(userId: string): Promise<NonNullable<AccountExport['imports']>> {
    const rows = await this.prisma.importJob.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { sourceFormat: true, status: true, createdAt: true, completedAt: true },
    });
    return rows.map(({ sourceFormat, status, createdAt, completedAt }) => ({
      sourceFormat, status, createdAt: createdAt.toISOString(), completedAt: completedAt?.toISOString() ?? null,
    }));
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
            season: { select: { seasonNumber: true, show: { select: { tmdbId: true } } } },
          },
          orderBy: { position: 'asc' },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => ({
      name: row.name,
      description: row.description,
      ...(row.coverImage != null ? { coverImage: row.coverImage } : {}),
      createdAt: row.createdAt.toISOString(),
      items: row.items.map((item): AccountExportListItem => ({
        mediaType: item.movie !== null ? ('movie' as const) : ('show' as const),
        tmdbId: (item.season?.show.tmdbId ?? item.show?.tmdbId ?? item.movie?.tmdbId) as number,
        ...(item.frenchTitle != null ? { frenchTitle: item.frenchTitle } : {}),
        ...(item.season ? { seasonNumber: item.season.seasonNumber } : {}),
        position: item.position,
      })),
    }));
  }
}

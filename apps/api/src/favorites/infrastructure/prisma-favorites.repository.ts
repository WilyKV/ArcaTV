import { Injectable } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';

import { FavoriteInvariantViolationError } from '../domain/errors.js';
import type { FavoriteRow } from '../application/use-cases/list-favorites.use-case.js';
import type { FavoriteRecord } from '../application/favorite.js';

export interface CreateFavoriteInput {
  userId: string;
  showId?: string;
  movieId?: string;
}

interface FavoriteWithMediaRow {
  id: string;
  userId: string;
  showId: string | null;
  movieId: string | null;
  createdAt: Date;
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
 * Single Prisma-backed repository for the whole `favorites` module — mirrors
 * `PrismaTrackingRepository`. Every query is explicitly scoped by `userId`
 * where relevant (OWASP A01 isolation).
 */
@Injectable()
export class PrismaFavoritesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * ADR-0010 "catch P2002" idempotence pattern: attempts an INSERT
   * unconditionally; on a UNIQUE violation (`@@unique([userId, showId])` /
   * `@@unique([userId, movieId])`), catches it and falls back to a
   * `findUnique` for the pre-existing row, returning `created: false`. Any
   * OTHER Prisma error propagates unchanged. Enriches the returned record
   * with the show/movie's title/posterPath (via a Prisma `include`) so
   * `FavoritesController` can build its response without a second round-trip.
   */
  async create(input: CreateFavoriteInput): Promise<{ record: FavoriteRecord; created: boolean }> {
    try {
      const row = await this.prisma.favorite.create({
        data: { userId: input.userId, showId: input.showId ?? null, movieId: input.movieId ?? null },
        include: MEDIA_INCLUDE,
      });
      return { record: this.toFavoriteRecord(row), created: true };
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      const existing = await this.findExisting(input);
      return { record: existing, created: false };
    }
  }

  private async findExisting(input: CreateFavoriteInput): Promise<FavoriteRecord> {
    if (input.showId !== undefined) {
      const row = await this.prisma.favorite.findUniqueOrThrow({
        where: { userId_showId: { userId: input.userId, showId: input.showId } },
        include: MEDIA_INCLUDE,
      });
      return this.toFavoriteRecord(row);
    }
    // review point 4 (invariant guard): the DB CHECK constraint on
    // `favorites` (prisma/schema.prisma) makes `movieId === undefined` here
    // unreachable in practice (showId is already known undefined) — this
    // guard replaces a silent `input.movieId ?? ''` fallback (which would
    // have looked up a favorite by an empty-string movieId) with an
    // explicit, named failure mapped to a 500 by FavoritesErrorFilter.
    if (input.movieId === undefined) {
      throw new FavoriteInvariantViolationError();
    }
    const row = await this.prisma.favorite.findUniqueOrThrow({
      where: { userId_movieId: { userId: input.userId, movieId: input.movieId } },
      include: MEDIA_INCLUDE,
    });
    return this.toFavoriteRecord(row);
  }

  private toFavoriteRecord(row: FavoriteWithMediaRow): FavoriteRecord {
    const media = row.show ?? row.movie;
    return {
      id: row.id,
      userId: row.userId,
      showId: row.showId,
      movieId: row.movieId,
      createdAt: row.createdAt,
      ...(media !== null ? { title: media.title, posterPath: media.posterPath } : {}),
    };
  }

  /**
   * ADR-0009 layer-3 defense in depth: scoped by `userId` directly in the
   * `where` clause so a cross-user lookup returns `null` at the query level
   * already — `assertOwnedFavorite` (layer 4) still runs downstream as a
   * redundant-by-design second check, so "not found" and "not yours" keep
   * mapping to the exact same 404.
   */
  async findById(favoriteId: string, userId: string): Promise<FavoriteRecord | null> {
    return this.prisma.favorite.findUnique({ where: { id: favoriteId, userId } });
  }

  async delete(favoriteId: string): Promise<void> {
    await this.prisma.favorite.delete({ where: { id: favoriteId } });
  }

  async findAllForUser(userId: string): Promise<FavoriteRow[]> {
    const rows = await this.prisma.favorite.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: MEDIA_INCLUDE,
    });
    return rows.map((row) => this.toFavoriteRow(row));
  }

  private toFavoriteRow(row: FavoriteWithMediaRow): FavoriteRow {
    const media = row.show ?? row.movie;
    if (media === null) {
      throw new Error('Favorite row has neither a show nor a movie relation.');
    }
    return {
      favoriteId: row.id,
      mediaType: row.showId !== null ? 'show' : 'movie',
      tmdbId: media.tmdbId,
      title: media.title,
      posterPath: media.posterPath,
      createdAt: row.createdAt,
    };
  }
}

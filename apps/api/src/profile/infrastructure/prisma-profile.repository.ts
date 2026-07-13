import { Injectable } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

import type { RawProfile } from '../application/use-cases/get-profile.use-case.js';
import type { UpdateProfilePersistedData } from '../application/use-cases/update-profile.use-case.js';

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Single Prisma-backed repository for the `profile` module — implements the
 * reader/writer ports of every profile use-case. All reads/writes are scoped
 * by the caller's userId (ADR-0009). Uses the high-level Prisma client API
 * (not raw SQL) for maximum type safety; the profile aggregate is a handful
 * of trivial indexed counts, so there is no N+1 concern.
 */
@Injectable()
export class PrismaProfileRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async readProfile(userId: string): Promise<RawProfile | null> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { displayName: true, bannerTmdbId: true, bannerMediaType: true },
    });
    if (user === null) {
      return null;
    }

    const [followingCount, followersCount, commentCount] = await Promise.all([
      this.prisma.follow.count({ where: { followerId: userId } }),
      this.prisma.follow.count({ where: { followingId: userId } }),
      this.prisma.rating.count({
        where: { userId, AND: [{ comment: { not: null } }, { comment: { not: '' } }] },
      }),
    ]);

    return {
      displayName: user.displayName,
      bannerTmdbId: user.bannerTmdbId,
      bannerMediaType: user.bannerMediaType,
      followingCount,
      followersCount,
      commentCount,
    };
  }

  async updateProfile(userId: string, data: UpdateProfilePersistedData): Promise<void> {
    // `data` only ever carries the keys the use-case explicitly set, so an
    // empty patch is a no-op UPDATE and a partial patch never nulls untouched
    // columns (Prisma ignores `undefined`).
    await this.prisma.user.update({ where: { id: userId }, data });
  }

  async userExists(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true },
    });
    return user !== null;
  }

  async follow(followerId: string, followingId: string): Promise<void> {
    // ADR-0010 "catch P2002" idempotence: re-following the same user is a
    // silent no-op rather than a 409.
    try {
      await this.prisma.follow.create({ data: { followerId, followingId } });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return;
      }
      throw error;
    }
  }

  async unfollow(followerId: string, followingId: string): Promise<void> {
    // Idempotent: deletes zero rows (never throws) when the edge is absent.
    await this.prisma.follow.deleteMany({ where: { followerId, followingId } });
  }
}

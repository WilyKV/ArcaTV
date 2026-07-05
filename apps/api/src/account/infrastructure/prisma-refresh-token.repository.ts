import { Injectable } from '@nestjs/common';

import { RefreshTokenReusedError } from '../domain/errors.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
}

/**
 * Prisma-backed implementation of the refresh-token repository ports used by
 * LoginUseCase, RefreshUseCase and LogoutUseCase (each of which only depends
 * on a narrower, structurally-compatible subset of this class).
 */
@Injectable()
export class PrismaRefreshTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.prisma.refreshToken.findUnique({ where: { tokenHash } });
  }

  async create(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: string }> {
    const created = await this.prisma.refreshToken.create({ data: input });
    return { id: created.id };
  }

  async revoke(id: string, patch: { replacedByTokenId?: string } = {}): Promise<void> {
    await this.prisma.refreshToken.update({
      where: { id },
      data: { revokedAt: new Date(), replacedByTokenId: patch.replacedByTokenId ?? null },
    });
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Inserts the rotated child token and revokes the stale parent in a single
   * DB transaction, guarding the revoke with `WHERE id = staleTokenId AND
   * revokedAt IS NULL`. Two concurrent requests presenting the same stale
   * token can both pass the application-level `findByTokenHash` read before
   * either writes; only one of these transactions can win the conditional
   * update, so the loser must fail instead of also succeeding (InitialPrompt.md
   * §10). Throwing inside the transaction callback rolls back the insert too,
   * leaving no orphaned child row behind for the losing request.
   */
  async rotate(input: {
    staleTokenId: string;
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: input.userId,
          familyId: input.familyId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        },
      });

      const revoked = await tx.refreshToken.updateMany({
        where: { id: input.staleTokenId, revokedAt: null },
        data: { revokedAt: new Date(), replacedByTokenId: created.id },
      });

      if (revoked.count === 0) {
        throw new RefreshTokenReusedError(input.familyId);
      }

      return { id: created.id };
    });
  }
}

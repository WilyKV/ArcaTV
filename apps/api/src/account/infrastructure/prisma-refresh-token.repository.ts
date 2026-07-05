import { Injectable } from '@nestjs/common';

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
}

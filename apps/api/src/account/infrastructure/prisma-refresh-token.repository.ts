import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { RefreshTokenReusedError } from '../domain/errors.js';
import { EmailAllowlistPolicy } from '../domain/email-allowlist-policy.js';
import type { RefreshTokenRecord } from '../domain/refresh-token.record.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';

/**
 * Prisma-backed implementation of the refresh-token repository ports used by
 * LoginUseCase, RefreshUseCase and LogoutUseCase (each of which only depends
 * on a narrower, structurally-compatible subset of this class).
 */
@Injectable()
export class PrismaRefreshTokenRepository {
  private readonly allowedEmails: EmailAllowlistPolicy;

  constructor(private readonly prisma: PrismaService, config: ConfigService) {
    this.allowedEmails = EmailAllowlistPolicy.fromCsv(config.get<string>('AUTH_ALLOWED_EMAILS'));
  }

  async findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { email: true, sessionVersion: true, deletedAt: true } } },
    });
    if (token === null || token.user.deletedAt !== null || token.sessionVersion !== token.user.sessionVersion) {
      return null;
    }
    if (!this.allowedEmails.isAllowed(token.user.email)) return null;
    return token;
  }

  async create(input: {
    userId: string;
    sessionVersion: number;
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
    sessionVersion: number;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: input.userId,
          sessionVersion: input.sessionVersion,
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

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { EmailAlreadyExistsError } from '../domain/errors.js';
import type { PublicUser } from '../domain/public-user.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import type { TwoFactorAccount } from '../application/use-cases/two-factor.use-cases.js';
import { TotpSecretProtector } from './totp-secret-protector.js';

export interface PrismaUserRepositoryLockoutConfig {
  maxFailedAttempts: number;
  lockoutDurationMs: number;
}

export interface UserAccountRecord {
  id: string;
  email: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil: Date | null;
  twoFactorEnabled: boolean;
  twoFactorSecret: string | null;
  sessionVersion: number;
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Prisma-backed implementation of the account use-cases' user repository
 * ports. A single class satisfies RegisterUseCase's, LoginUseCase's, and the
 * refresh flow's (narrower, structurally-compatible) repository interfaces.
 */
@Injectable()
export class PrismaUserRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lockout: PrismaUserRepositoryLockoutConfig,
    private readonly secrets: TotpSecretProtector,
  ) {}

  async findByEmail(email: string): Promise<UserAccountRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user === null || user.deletedAt !== null) {
      return null;
    }

    return {
      id: user.id,
      email: user.email,
      passwordHash: user.passwordHash,
      failedAttempts: user.failedLoginCount,
      lockedUntil: user.lockedUntil,
      twoFactorEnabled: user.twoFactorEnabled,
      twoFactorSecret: user.twoFactorSecret === null ? null : this.secrets.decrypt(user.id, user.twoFactorSecret),
      sessionVersion: user.sessionVersion,
    };
  }

  async findTwoFactorAccount(userId: string): Promise<TwoFactorAccount | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        passwordHash: true,
        sessionVersion: true,
        twoFactorSecret: true,
        twoFactorEnabled: true,
        twoFactorPendingSecret: true,
        twoFactorPendingUntil: true,
        deletedAt: true,
      },
    });
    if (user === null || user.deletedAt !== null) return null;
    return {
      email: user.email,
      passwordHash: user.passwordHash,
      sessionVersion: user.sessionVersion,
      enabled: user.twoFactorEnabled,
      secret: user.twoFactorSecret,
      pendingSecret: user.twoFactorPendingSecret,
      pendingUntil: user.twoFactorPendingUntil,
    };
  }

  async stageTwoFactor(userId: string, sessionVersion: number, secret: string, until: Date): Promise<boolean> {
    const updated = await this.prisma.user.updateMany({
      where: { id: userId, sessionVersion, deletedAt: null },
      data: { twoFactorPendingSecret: secret, twoFactorPendingUntil: until },
    });
    return updated.count === 1;
  }

  async confirmTwoFactor(userId: string, sessionVersion: number, secret: string, now: Date): Promise<boolean> {
    const updated = await this.prisma.user.updateMany({
      where: {
        id: userId,
        sessionVersion,
        deletedAt: null,
        twoFactorPendingSecret: secret,
        twoFactorPendingUntil: { gt: now },
      },
      data: {
        twoFactorEnabled: true,
        twoFactorSecret: secret,
        twoFactorPendingSecret: null,
        twoFactorPendingUntil: null,
        sessionVersion: { increment: 1 },
      },
    });
    return updated.count === 1;
  }

  async disableTwoFactor(userId: string, sessionVersion: number): Promise<boolean> {
    const updated = await this.prisma.user.updateMany({
      where: { id: userId, sessionVersion, deletedAt: null, twoFactorEnabled: true },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorPendingSecret: null,
        twoFactorPendingUntil: null,
        sessionVersion: { increment: 1 },
      },
    });
    return updated.count === 1;
  }

  async findById(
    userId: string,
  ): Promise<(PublicUser & { isAdmin: boolean; twoFactorEnabled: boolean }) | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (user === null || user.deletedAt !== null) {
      return null;
    }

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt.toISOString(),
      isAdmin: user.isAdmin,
      twoFactorEnabled: user.twoFactorEnabled,
    };
  }

  async findCredentialsById(
    userId: string,
  ): Promise<{ id: string; passwordHash: string } | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (user === null || user.deletedAt !== null) {
      return null;
    }

    return { id: user.id, passwordHash: user.passwordHash };
  }

  async updatePassword(userId: string, currentHash: string, passwordHash: string): Promise<boolean> {
    const updated = await this.prisma.user.updateMany({
      where: { id: userId, passwordHash: currentHash, deletedAt: null },
      data: {
        passwordHash,
        sessionVersion: { increment: 1 },
        twoFactorPendingSecret: null,
        twoFactorPendingUntil: null,
      },
    });
    return updated.count === 1;
  }

  /**
   * Hard delete (RGPD right to erasure, Module D tranche D1) — NOT a
   * soft-delete. Every relation carrying a FK to `User` is declared
   * `onDelete: Cascade` in schema.prisma, so this single delete purges all
   * of the user's rows at the DB level. Idempotent against a
   * concurrent/already-deleted row (Prisma P2025): the caller
   * (DeleteAccountUseCase) has already verified the account exists and the
   * password matches before calling this, so a race here is harmless to
   * treat as "already gone" rather than an error.
   */
  async deleteById(userId: string): Promise<void> {
    try {
      await this.prisma.user.delete({ where: { id: userId } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return;
      }
      throw error;
    }
  }

  async create(input: {
    email: string;
    passwordHash: string;
    displayName: string;
  }): Promise<PublicUser> {
    try {
      const user = await this.prisma.user.create({ data: input });
      return {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        createdAt: user.createdAt.toISOString(),
      };
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        throw new EmailAlreadyExistsError();
      }
      throw error;
    }
  }

  async updateLockoutState(
    userId: string,
    state: { failedAttempts: number; lockedUntil: Date | null },
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { failedLoginCount: state.failedAttempts, lockedUntil: state.lockedUntil },
    });
  }

  /**
   * Bumps `failed_login_count` and conditionally sets `locked_until` in a
   * single atomic `UPDATE ... RETURNING` statement (InitialPrompt.md §10):
   * Postgres resolves `failed_login_count + 1` server-side under the row's
   * own lock, so two concurrent failed logins can never both read the same
   * stale count and silently lose an increment the way a use-case-side
   * read-modify-write would.
   */
  async incrementFailedAttempts(
    userId: string,
    now: Date,
  ): Promise<{ failedAttempts: number; lockedUntil: Date | null }> {
    const lockedUntilIfThresholdReached = new Date(now.getTime() + this.lockout.lockoutDurationMs);
    const rows = await this.prisma.$queryRaw<
      Array<{ failed_login_count: number; locked_until: Date | null }>
    >(Prisma.sql`
      UPDATE users
      SET failed_login_count = failed_login_count + 1,
          locked_until = CASE
            WHEN failed_login_count + 1 >= ${this.lockout.maxFailedAttempts}
            THEN ${lockedUntilIfThresholdReached}
            ELSE locked_until
          END
      WHERE id = ${userId}::uuid
      RETURNING failed_login_count, locked_until
    `);

    const row = rows[0];
    if (row === undefined) {
      throw new Error(`Cannot increment failed attempts: user ${userId} not found.`);
    }

    return { failedAttempts: row.failed_login_count, lockedUntil: row.locked_until };
  }
}

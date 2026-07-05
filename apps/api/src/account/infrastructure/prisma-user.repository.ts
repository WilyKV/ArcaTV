import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { EmailAlreadyExistsError } from '../domain/errors.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';

export interface UserAccountRecord {
  id: string;
  email: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil: Date | null;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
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
  constructor(private readonly prisma: PrismaService) {}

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
    };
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
}

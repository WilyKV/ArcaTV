import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type { ReferralRepositoryPort, ReferralSelf } from '../application/ports/referral-repository.port.js';

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

@Injectable()
export class PrismaReferralRepository implements ReferralRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async getSelf(userId: string): Promise<ReferralSelf | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { referralCode: true, referredById: true, deletedAt: true },
    });
    if (user === null || user.deletedAt !== null) return null;
    return { referralCode: user.referralCode, referredById: user.referredById };
  }

  async countReferred(userId: string): Promise<number> {
    return this.prisma.user.count({ where: { referredById: userId, deletedAt: null } });
  }

  async trySaveCode(userId: string, code: string): Promise<boolean> {
    try {
      const result = await this.prisma.user.updateMany({
        where: { id: userId, referralCode: null },
        data: { referralCode: code },
      });
      return result.count === 1;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  }

  async findUserIdByCode(code: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { referralCode: code },
      select: { id: true, deletedAt: true },
    });
    if (user === null || user.deletedAt !== null) return null;
    return user.id;
  }

  async setReferrer(userId: string, referrerId: string): Promise<boolean> {
    const result = await this.prisma.user.updateMany({
      where: { id: userId, referredById: null },
      data: { referredById: referrerId },
    });
    return result.count === 1;
  }
}

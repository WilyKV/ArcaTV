import { Injectable } from '@nestjs/common';

import type { PrismaService } from '../../common/prisma/prisma.service.js';
import type { CloudEntitlement, CloudStatusPort } from '../application/ports/cloud-status.port.js';

/**
 * Prisma-backed `CloudStatusPort`. Selects only the fields the cloud
 * entitlement decision needs (`email`, `isAdmin`) — never a secret — and
 * treats a soft-deleted account as absent (`null`), mirroring
 * `PrismaAdminRepository.isAdmin`.
 */
@Injectable()
export class PrismaCloudStatusRepository implements CloudStatusPort {
  constructor(private readonly prisma: PrismaService) {}

  async findEntitlement(userId: string): Promise<CloudEntitlement | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, isAdmin: true, deletedAt: true },
    });
    if (user === null || user.deletedAt !== null) {
      return null;
    }
    return { email: user.email, isAdmin: user.isAdmin };
  }
}

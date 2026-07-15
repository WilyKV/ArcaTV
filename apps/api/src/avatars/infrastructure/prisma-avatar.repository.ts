import { Injectable } from '@nestjs/common';

import type { PrismaService } from '../../common/prisma/prisma.service.js';

export interface AvatarRecord {
  id: string;
  label: string;
  image: string;
}

/**
 * Prisma-backed access to the admin-managed avatar catalog. The list is public
 * to authenticated users; create/delete are admin-only (guarded at the
 * controller). Ordered oldest-first for a stable catalog.
 */
@Injectable()
export class PrismaAvatarRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<AvatarRecord[]> {
    return this.prisma.avatar.findMany({
      orderBy: { createdAt: 'asc' },
      select: { id: true, label: true, image: true },
    });
  }

  async create(input: { label: string; image: string }): Promise<AvatarRecord> {
    return this.prisma.avatar.create({
      data: { label: input.label, image: input.image },
      select: { id: true, label: true, image: true },
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.avatar.deleteMany({ where: { id } });
  }
}

import type { AdminOverviewResponse, AdminUser } from '@arcatv/shared';

import type { PrismaService } from '../../common/prisma/prisma.service.js';

export interface AdminUsersPage {
  items: AdminUser[];
  totalItems: number;
}

/**
 * Read/write data access for the admin panel. Aggregation-only reads (platform
 * counters, paginated user directory) plus the admin-flag mutation. Never
 * selects secrets (passwordHash / two_factor_secret).
 */
export class PrismaAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async isAdmin(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isAdmin: true, deletedAt: true, twoFactorEnabled: true },
    });
    return user !== null && user.deletedAt === null && user.isAdmin && user.twoFactorEnabled;
  }

  async overview(): Promise<AdminOverviewResponse> {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [
      total,
      deleted,
      admins,
      withTwoFactor,
      newLast30Days,
      trackedItems,
      episodeWatches,
      ratings,
      lists,
      favorites,
      importsTotal,
      importsPending,
      importsProcessing,
      importsCompleted,
      importsCompletedWithErrors,
      importsFailed,
    ] = await this.prisma.$transaction([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { deletedAt: { not: null } } }),
      this.prisma.user.count({ where: { isAdmin: true, deletedAt: null } }),
      this.prisma.user.count({ where: { twoFactorEnabled: true, deletedAt: null } }),
      this.prisma.user.count({ where: { deletedAt: null, createdAt: { gte: thirtyDaysAgo } } }),
      this.prisma.trackedItem.count(),
      this.prisma.episodeWatch.count(),
      this.prisma.rating.count(),
      this.prisma.list.count(),
      this.prisma.favorite.count(),
      this.prisma.importJob.count(),
      this.prisma.importJob.count({ where: { status: 'PENDING' } }),
      this.prisma.importJob.count({ where: { status: 'PROCESSING' } }),
      this.prisma.importJob.count({ where: { status: 'COMPLETED' } }),
      this.prisma.importJob.count({ where: { status: 'COMPLETED_WITH_ERRORS' } }),
      this.prisma.importJob.count({ where: { status: 'FAILED' } }),
    ]);

    return {
      users: { total, active: total - deleted, deleted, admins, withTwoFactor, newLast30Days },
      content: { trackedItems, episodeWatches, ratings, lists, favorites },
      imports: {
        total: importsTotal,
        pending: importsPending,
        processing: importsProcessing,
        completed: importsCompleted,
        completedWithErrors: importsCompletedWithErrors,
        failed: importsFailed,
      },
    };
  }

  async listUsers(input: { search?: string; page: number; pageSize: number }): Promise<AdminUsersPage> {
    const where =
      input.search === undefined
        ? {}
        : {
            OR: [
              { email: { contains: input.search, mode: 'insensitive' as const } },
              { displayName: { contains: input.search, mode: 'insensitive' as const } },
            ],
          };
    const [totalItems, rows] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
        select: {
          id: true,
          email: true,
          displayName: true,
          isAdmin: true,
          twoFactorEnabled: true,
          createdAt: true,
          deletedAt: true,
          _count: { select: { trackedItems: true, ratings: true, lists: true, favorites: true } },
        },
      }),
    ]);

    const items: AdminUser[] = rows.map((row) => ({
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      isAdmin: row.isAdmin,
      twoFactorEnabled: row.twoFactorEnabled,
      createdAt: row.createdAt.toISOString(),
      deletedAt: row.deletedAt === null ? null : row.deletedAt.toISOString(),
      counts: {
        trackedItems: row._count.trackedItems,
        ratings: row._count.ratings,
        lists: row._count.lists,
        favorites: row._count.favorites,
      },
    }));

    return { items, totalItems };
  }

  async setAdmin(userId: string, isAdmin: boolean): Promise<boolean> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { deletedAt: true } });
    if (user === null || user.deletedAt !== null) return false;
    await this.prisma.user.update({ where: { id: userId }, data: { isAdmin } });
    return true;
  }
}

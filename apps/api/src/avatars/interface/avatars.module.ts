import { Module } from '@nestjs/common';

import { AdminGuard } from '../../admin/interface/admin.guard.js';
import { PrismaAdminRepository } from '../../admin/infrastructure/prisma-admin.repository.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { PrismaAvatarRepository } from '../infrastructure/prisma-avatar.repository.js';
import { AvatarsController } from './avatars.controller.js';

/**
 * DI composition root for the avatar catalog. Provides its own
 * `PrismaAdminRepository`/`AdminGuard` (stateless) so the admin-only routes can
 * be guarded without importing the whole AdminModule.
 */
@Module({
  imports: [PrismaModule],
  controllers: [AvatarsController],
  providers: [
    {
      provide: PrismaAvatarRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaAvatarRepository => new PrismaAvatarRepository(prisma),
    },
    {
      provide: PrismaAdminRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaAdminRepository => new PrismaAdminRepository(prisma),
    },
    AdminGuard,
  ],
})
export class AvatarsModule {}

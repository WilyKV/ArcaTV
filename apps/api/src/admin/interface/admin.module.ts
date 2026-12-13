import { Module } from '@nestjs/common';

import { AccountModule } from '../../account/interface/account.module.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { GetAdminOverviewUseCase } from '../application/use-cases/get-admin-overview.use-case.js';
import { GetAdminUsersUseCase } from '../application/use-cases/get-admin-users.use-case.js';
import { SetUserAdminUseCase } from '../application/use-cases/set-user-admin.use-case.js';
import { PrismaAdminRepository } from '../infrastructure/prisma-admin.repository.js';
import { AdminController } from './admin.controller.js';
import { AdminGuard } from './admin.guard.js';

/**
 * DI composition root for the admin module (mirrors the other feature modules):
 * one PrismaAdminRepository implements every read/write port, adapted per
 * use-case. AdminGuard also depends on it for the isAdmin check.
 */
@Module({
  imports: [PrismaModule, AccountModule],
  controllers: [AdminController],
  providers: [
    {
      provide: PrismaAdminRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaAdminRepository => new PrismaAdminRepository(prisma),
    },
    {
      provide: GetAdminOverviewUseCase,
      inject: [PrismaAdminRepository],
      useFactory: (repository: PrismaAdminRepository): GetAdminOverviewUseCase =>
        new GetAdminOverviewUseCase({ reader: repository }),
    },
    {
      provide: GetAdminUsersUseCase,
      inject: [PrismaAdminRepository],
      useFactory: (repository: PrismaAdminRepository): GetAdminUsersUseCase =>
        new GetAdminUsersUseCase({ reader: repository }),
    },
    {
      provide: SetUserAdminUseCase,
      inject: [PrismaAdminRepository],
      useFactory: (repository: PrismaAdminRepository): SetUserAdminUseCase =>
        new SetUserAdminUseCase({ writer: repository }),
    },
    AdminGuard,
  ],
})
export class AdminModule {}

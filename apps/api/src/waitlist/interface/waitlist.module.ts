import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { JoinWaitlistUseCase } from '../application/use-cases/join-waitlist.use-case.js';
import { PrismaWaitlistRepository } from '../infrastructure/prisma-waitlist.repository.js';
import { WaitlistController } from './waitlist.controller.js';

@Module({
  imports: [PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [WaitlistController],
  providers: [
    PrismaWaitlistRepository,
    {
      provide: JoinWaitlistUseCase,
      inject: [PrismaWaitlistRepository],
      useFactory: (repository: PrismaWaitlistRepository): JoinWaitlistUseCase =>
        new JoinWaitlistUseCase({ repository }),
    },
  ],
})
export class WaitlistModule {}

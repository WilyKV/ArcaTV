import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { REFERRAL_CODE_GENERATOR } from '../application/ports/referral-code-generator.port.js';
import { REFERRAL_REPOSITORY } from '../application/ports/referral-repository.port.js';
import { GetReferralStatusUseCase } from '../application/use-cases/get-referral-status.use-case.js';
import { RedeemReferralUseCase } from '../application/use-cases/redeem-referral.use-case.js';
import { CryptoReferralCodeGenerator } from '../infrastructure/crypto-referral-code-generator.js';
import { PrismaReferralRepository } from '../infrastructure/prisma-referral.repository.js';
import { ReferralsController } from './referrals.controller.js';

/**
 * DI composition root for the `referrals` module (mirrors the other feature
 * modules): one Prisma-backed repository + a CSPRNG code generator, adapted per
 * use-case.
 */
@Module({
  imports: [PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [ReferralsController],
  providers: [
    {
      provide: REFERRAL_REPOSITORY,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaReferralRepository => new PrismaReferralRepository(prisma),
    },
    { provide: REFERRAL_CODE_GENERATOR, useFactory: (): CryptoReferralCodeGenerator => new CryptoReferralCodeGenerator() },
    {
      provide: GetReferralStatusUseCase,
      inject: [REFERRAL_REPOSITORY, REFERRAL_CODE_GENERATOR],
      useFactory: (repository: PrismaReferralRepository, codeGenerator: CryptoReferralCodeGenerator): GetReferralStatusUseCase =>
        new GetReferralStatusUseCase({ repository, codeGenerator }),
    },
    {
      provide: RedeemReferralUseCase,
      inject: [REFERRAL_REPOSITORY],
      useFactory: (repository: PrismaReferralRepository): RedeemReferralUseCase =>
        new RedeemReferralUseCase({ repository }),
    },
  ],
})
export class ReferralsModule {}

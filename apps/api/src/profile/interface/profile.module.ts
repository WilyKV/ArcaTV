import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { GetProfileUseCase } from '../application/use-cases/get-profile.use-case.js';
import { UpdateProfileUseCase } from '../application/use-cases/update-profile.use-case.js';
import { FollowUserUseCase } from '../application/use-cases/follow-user.use-case.js';
import { UnfollowUserUseCase } from '../application/use-cases/unfollow-user.use-case.js';
import { PrismaProfileRepository } from '../infrastructure/prisma-profile.repository.js';
import { ProfileController } from './profile.controller.js';

/**
 * DI composition root for the `profile` module (mirrors TrackingModule): one
 * `PrismaProfileRepository` instance adapted per use-case into the exact port
 * shape each expects (structural objects, no extra adapter classes).
 */
@Module({
  imports: [PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [ProfileController],
  providers: [
    {
      provide: PrismaProfileRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaProfileRepository => new PrismaProfileRepository(prisma),
    },
    {
      provide: GetProfileUseCase,
      inject: [PrismaProfileRepository],
      useFactory: (repository: PrismaProfileRepository): GetProfileUseCase =>
        new GetProfileUseCase({ profileReader: { readProfile: (userId) => repository.readProfile(userId) } }),
    },
    {
      provide: UpdateProfileUseCase,
      inject: [PrismaProfileRepository],
      useFactory: (repository: PrismaProfileRepository): UpdateProfileUseCase =>
        new UpdateProfileUseCase({
          profileWriter: { updateProfile: (userId, data) => repository.updateProfile(userId, data) },
          profileReader: { readProfile: (userId) => repository.readProfile(userId) },
        }),
    },
    {
      provide: FollowUserUseCase,
      inject: [PrismaProfileRepository],
      useFactory: (repository: PrismaProfileRepository): FollowUserUseCase =>
        new FollowUserUseCase({
          followWriter: { follow: (followerId, followingId) => repository.follow(followerId, followingId) },
          targetReader: { userExists: (userId) => repository.userExists(userId) },
        }),
    },
    {
      provide: UnfollowUserUseCase,
      inject: [PrismaProfileRepository],
      useFactory: (repository: PrismaProfileRepository): UnfollowUserUseCase =>
        new UnfollowUserUseCase({
          followWriter: { unfollow: (followerId, followingId) => repository.unfollow(followerId, followingId) },
        }),
    },
  ],
})
export class ProfileModule {}

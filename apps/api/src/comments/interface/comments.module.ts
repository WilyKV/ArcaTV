import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';

import { CloudAccessPolicy } from '../../account/domain/cloud-access-policy.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { CLOUD_STATUS } from '../application/ports/cloud-status.port.js';
import { CountCommentsUseCase } from '../application/use-cases/count-comments.use-case.js';
import { DeleteCommentUseCase } from '../application/use-cases/delete-comment.use-case.js';
import { GetCommentByTargetUseCase } from '../application/use-cases/get-comment-by-target.use-case.js';
import { UpsertCommentUseCase } from '../application/use-cases/upsert-comment.use-case.js';
import { PrismaCloudStatusRepository } from '../infrastructure/prisma-cloud-status.repository.js';
import { PrismaCommentsRepository } from '../infrastructure/prisma-comments.repository.js';
import { CloudGuard } from './cloud.guard.js';
import { CommentsController } from './comments.controller.js';

/**
 * Splits the raw `AUTH_ADMIN_EMAILS` CSV env value into a list of emails —
 * same helper as account.module.ts. `CloudAccessPolicy` is built here (rather
 * than imported from AccountModule, which does not export it) so this module
 * stays independently composable; both instances read the same env value, so
 * they agree.
 */
function parseAllowedEmails(raw: string | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  return raw
    .split(',')
    .map((email) => email.trim())
    .filter((email) => email.length > 0);
}

/**
 * DI composition root for the `comments` module (mirrors RatingsModule). One
 * `PrismaCommentsRepository` instance backs every use-case; `CloudGuard`
 * enforces the cloud-tier gate using `CloudAccessPolicy` + a Prisma-backed
 * `CLOUD_STATUS` port.
 */
@Module({
  imports: [PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [CommentsController],
  providers: [
    {
      provide: PrismaCommentsRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaCommentsRepository => new PrismaCommentsRepository(prisma),
    },
    {
      provide: CLOUD_STATUS,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaCloudStatusRepository => new PrismaCloudStatusRepository(prisma),
    },
    {
      provide: CloudAccessPolicy,
      inject: [ConfigService],
      useFactory: (config: ConfigService): CloudAccessPolicy =>
        new CloudAccessPolicy(parseAllowedEmails(config.get<string>('AUTH_ADMIN_EMAILS'))),
    },
    CloudGuard,
    {
      provide: UpsertCommentUseCase,
      inject: [PrismaCommentsRepository],
      useFactory: (repository: PrismaCommentsRepository): UpsertCommentUseCase =>
        new UpsertCommentUseCase({ commentRepository: repository }),
    },
    {
      provide: GetCommentByTargetUseCase,
      inject: [PrismaCommentsRepository],
      useFactory: (repository: PrismaCommentsRepository): GetCommentByTargetUseCase =>
        new GetCommentByTargetUseCase({ commentRepository: repository }),
    },
    {
      provide: DeleteCommentUseCase,
      inject: [PrismaCommentsRepository],
      useFactory: (repository: PrismaCommentsRepository): DeleteCommentUseCase =>
        new DeleteCommentUseCase({ commentRepository: repository }),
    },
    {
      provide: CountCommentsUseCase,
      inject: [PrismaCommentsRepository],
      useFactory: (repository: PrismaCommentsRepository): CountCommentsUseCase =>
        new CountCommentsUseCase({ commentRepository: repository }),
    },
  ],
})
export class CommentsModule {}

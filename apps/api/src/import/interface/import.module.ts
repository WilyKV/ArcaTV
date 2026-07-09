import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { CreateImportJobUseCase } from '../application/use-cases/create-import-job.use-case.js';
import { GetImportJobUseCase } from '../application/use-cases/get-import-job.use-case.js';
import { ListImportJobsUseCase } from '../application/use-cases/list-import-jobs.use-case.js';
import { PrismaImportRepository } from '../infrastructure/prisma-import.repository.js';
import { Sha256FileHasher } from '../infrastructure/sha256-file-hasher.js';
import { ZipArchiveReader } from '../infrastructure/zip-archive.reader.js';
import { ImportController } from './import.controller.js';

/**
 * DI composition root for the `import` module (mirrors FavoritesModule/
 * TrackingModule): one `PrismaImportRepository` instance implements both
 * `ImportJobRepositoryPort` and `ImportRecordRepositoryPort`, adapted per
 * use-case into the exact port shape each one's spec expects.
 */
@Module({
  imports: [PrismaModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [ImportController],
  providers: [
    {
      provide: PrismaImportRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaImportRepository => new PrismaImportRepository(prisma),
    },
    { provide: Sha256FileHasher, useFactory: (): Sha256FileHasher => new Sha256FileHasher() },
    { provide: ZipArchiveReader, useFactory: (): ZipArchiveReader => new ZipArchiveReader() },
    {
      provide: CreateImportJobUseCase,
      inject: [Sha256FileHasher, ZipArchiveReader, PrismaImportRepository],
      useFactory: (
        fileHasher: Sha256FileHasher,
        archiveReader: ZipArchiveReader,
        repository: PrismaImportRepository,
      ): CreateImportJobUseCase =>
        new CreateImportJobUseCase({
          fileHasher,
          archiveReader,
          jobRepository: repository,
          recordRepository: repository,
        }),
    },
    {
      provide: GetImportJobUseCase,
      inject: [PrismaImportRepository],
      useFactory: (repository: PrismaImportRepository): GetImportJobUseCase =>
        new GetImportJobUseCase({ jobRepository: repository }),
    },
    {
      provide: ListImportJobsUseCase,
      inject: [PrismaImportRepository],
      useFactory: (repository: PrismaImportRepository): ListImportJobsUseCase =>
        new ListImportJobsUseCase({ jobRepository: repository }),
    },
  ],
})
export class ImportModule {}

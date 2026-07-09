import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { CATALOG_TARGET_LOCATOR, type CatalogTargetLocatorPort } from '../../catalog/application/ports/catalog-target-locator.port.js';
import { GetOrSyncShowUseCase } from '../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import { ResolveMediaByExternalIdUseCase } from '../../catalog/application/use-cases/resolve-media-by-external-id.use-case.js';
import { CatalogModule } from '../../catalog/interface/catalog.module.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { CLOCK } from '../application/ports/clock.port.js';
import { CreateImportJobUseCase } from '../application/use-cases/create-import-job.use-case.js';
import { GetImportJobUseCase } from '../application/use-cases/get-import-job.use-case.js';
import { ListImportJobsUseCase } from '../application/use-cases/list-import-jobs.use-case.js';
import { ProcessImportJobUseCase } from '../application/use-cases/process-import-job.use-case.js';
import { ResolveSeriesUseCase } from '../application/use-cases/resolve-series.use-case.js';
import type { SeriesResolverPort } from '../application/ports/series-resolver.port.js';
import { CatalogEpisodeLocatorAdapter } from '../infrastructure/catalog-episode-locator.adapter.js';
import { PrismaImportRepository } from '../infrastructure/prisma-import.repository.js';
import { PrismaImportWatchWriterRepository } from '../infrastructure/prisma-import-watch-writer.repository.js';
import { Sha256FileHasher } from '../infrastructure/sha256-file-hasher.js';
import { SystemClock } from '../infrastructure/system-clock.js';
import { ZipArchiveReader } from '../infrastructure/zip-archive.reader.js';
import { ImportController } from './import.controller.js';

/**
 * DI composition root for the `import` module (mirrors FavoritesModule/
 * TrackingModule): one `PrismaImportRepository` instance implements both
 * `ImportJobRepositoryPort` and `ImportRecordRepositoryPort`, adapted per
 * use-case into the exact port shape each one's spec expects.
 *
 * `CatalogModule` is imported so `ProcessImportJobUseCase` (T-c4) can reuse
 * the EXISTING `ResolveMediaByExternalIdUseCase`/`GetOrSyncShowUseCase`
 * (behind `ResolveSeriesUseCase`, the ACL) and `CATALOG_TARGET_LOCATOR`
 * (behind `CatalogEpisodeLocatorAdapter`, the ACL) it exports — same pattern
 * as `RatingsModule`.
 */
@Module({
  imports: [PrismaModule, CatalogModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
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
    {
      provide: PrismaImportWatchWriterRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaImportWatchWriterRepository =>
        new PrismaImportWatchWriterRepository(prisma),
    },
    { provide: CLOCK, useFactory: (): SystemClock => new SystemClock() },
    {
      provide: CatalogEpisodeLocatorAdapter,
      inject: [CATALOG_TARGET_LOCATOR],
      useFactory: (catalogTargetLocator: CatalogTargetLocatorPort): CatalogEpisodeLocatorAdapter =>
        new CatalogEpisodeLocatorAdapter(catalogTargetLocator),
    },
    {
      provide: ProcessImportJobUseCase,
      inject: [
        PrismaImportRepository,
        ResolveMediaByExternalIdUseCase,
        GetOrSyncShowUseCase,
        CatalogEpisodeLocatorAdapter,
        PrismaImportWatchWriterRepository,
        CLOCK,
      ],
      useFactory: (
        repository: PrismaImportRepository,
        resolveMediaByExternalId: ResolveMediaByExternalIdUseCase,
        getOrSyncShow: GetOrSyncShowUseCase,
        episodeLocator: CatalogEpisodeLocatorAdapter,
        watchWriter: PrismaImportWatchWriterRepository,
        clock: SystemClock,
      ): ProcessImportJobUseCase =>
        new ProcessImportJobUseCase({
          jobRepository: repository,
          recordRepository: repository,
          // FIX 4: a fresh `ResolveSeriesUseCase` (and its per-instance
          // memoization cache) is built once per `execute()` call, never
          // reused across runs — see ProcessImportJobDeps.seriesResolverFactory.
          seriesResolverFactory: (): SeriesResolverPort =>
            new ResolveSeriesUseCase({ resolveMediaByExternalId, getOrSyncShow }),
          episodeLocator,
          watchWriter,
          clock,
        }),
    },
  ],
})
export class ImportModule {}

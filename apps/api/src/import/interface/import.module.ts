import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { CATALOG_TARGET_LOCATOR, type CatalogTargetLocatorPort } from '../../catalog/application/ports/catalog-target-locator.port.js';
import { GetMovieDetailsUseCase } from '../../catalog/application/use-cases/get-movie-details.use-case.js';
import { GetOrSyncShowUseCase } from '../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import { ResolveMediaByExternalIdUseCase } from '../../catalog/application/use-cases/resolve-media-by-external-id.use-case.js';
import { ResolveMediaByTitleUseCase } from '../../catalog/application/use-cases/resolve-media-by-title.use-case.js';
import { CatalogModule } from '../../catalog/interface/catalog.module.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { CLOCK } from '../application/ports/clock.port.js';
import { CreateImportJobUseCase } from '../application/use-cases/create-import-job.use-case.js';
import { GetImportJobUseCase } from '../application/use-cases/get-import-job.use-case.js';
import { ListImportJobsUseCase } from '../application/use-cases/list-import-jobs.use-case.js';
import { ListImportRecordsUseCase } from '../application/use-cases/list-import-records.use-case.js';
import { ProcessImportJobUseCase } from '../application/use-cases/process-import-job.use-case.js';
import { ResolveImportLocalUseCase } from '../application/use-cases/resolve-import-local.use-case.js';
import { ResolveImportRecordUseCase } from '../application/use-cases/resolve-import-record.use-case.js';
import { RetryUnresolvedRecordsUseCase } from '../application/use-cases/retry-unresolved-records.use-case.js';
import { ResolveListItemUseCase } from '../application/use-cases/resolve-list-item.use-case.js';
import { ResolveMovieUseCase } from '../application/use-cases/resolve-movie.use-case.js';
import { ResolveSeriesUseCase } from '../application/use-cases/resolve-series.use-case.js';
import type { ListItemResolverPort } from '../application/ports/list-item-resolver.port.js';
import type { MovieResolverPort } from '../application/ports/movie-resolver.port.js';
import type { SeriesResolverPort } from '../application/ports/series-resolver.port.js';
import { CatalogEpisodeLocatorAdapter } from '../infrastructure/catalog-episode-locator.adapter.js';
import { PrismaImportRepository } from '../infrastructure/prisma-import.repository.js';
import { PrismaImportFavoriteWriterRepository } from '../infrastructure/prisma-import-favorite-writer.repository.js';
import { PrismaImportListWriterRepository } from '../infrastructure/prisma-import-list-writer.repository.js';
import { PrismaImportRatingWriterRepository } from '../infrastructure/prisma-import-rating-writer.repository.js';
import { PrismaImportWatchWriterRepository } from '../infrastructure/prisma-import-watch-writer.repository.js';
import { Sha256FileHasher } from '../infrastructure/sha256-file-hasher.js';
import { SystemClock } from '../infrastructure/system-clock.js';
import { ZipArchiveReader } from '../infrastructure/zip-archive.reader.js';
import { ImportController } from './import.controller.js';
import { ImportJobScheduler } from './import-job.scheduler.js';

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
      provide: ListImportRecordsUseCase,
      inject: [PrismaImportRepository],
      useFactory: (repository: PrismaImportRepository): ListImportRecordsUseCase =>
        new ListImportRecordsUseCase({ jobRepository: repository, recordRepository: repository }),
    },
    {
      provide: RetryUnresolvedRecordsUseCase,
      inject: [PrismaImportRepository],
      useFactory: (repository: PrismaImportRepository): RetryUnresolvedRecordsUseCase =>
        new RetryUnresolvedRecordsUseCase({ jobRepository: repository, recordRepository: repository }),
    },
    {
      provide: ResolveImportRecordUseCase,
      inject: [PrismaImportRepository],
      useFactory: (repository: PrismaImportRepository): ResolveImportRecordUseCase =>
        new ResolveImportRecordUseCase({ jobRepository: repository, recordRepository: repository }),
    },
    {
      provide: PrismaImportWatchWriterRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaImportWatchWriterRepository =>
        new PrismaImportWatchWriterRepository(prisma),
    },
    {
      provide: PrismaImportFavoriteWriterRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaImportFavoriteWriterRepository =>
        new PrismaImportFavoriteWriterRepository(prisma),
    },
    {
      provide: PrismaImportRatingWriterRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaImportRatingWriterRepository =>
        new PrismaImportRatingWriterRepository(prisma),
    },
    {
      provide: PrismaImportListWriterRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaImportListWriterRepository =>
        new PrismaImportListWriterRepository(prisma),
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
        ResolveMediaByTitleUseCase,
        GetMovieDetailsUseCase,
        CatalogEpisodeLocatorAdapter,
        PrismaImportWatchWriterRepository,
        PrismaImportFavoriteWriterRepository,
        PrismaImportRatingWriterRepository,
        PrismaImportListWriterRepository,
        CLOCK,
      ],
      useFactory: (
        repository: PrismaImportRepository,
        resolveMediaByExternalId: ResolveMediaByExternalIdUseCase,
        getOrSyncShow: GetOrSyncShowUseCase,
        resolveMediaByTitle: ResolveMediaByTitleUseCase,
        getMovieDetails: GetMovieDetailsUseCase,
        episodeLocator: CatalogEpisodeLocatorAdapter,
        watchWriter: PrismaImportWatchWriterRepository,
        favoriteWriter: PrismaImportFavoriteWriterRepository,
        ratingWriter: PrismaImportRatingWriterRepository,
        listWriter: PrismaImportListWriterRepository,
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
          // T-d4: mirrors seriesResolverFactory's per-run scoping (FIX 4) for
          // movie resolution — a fresh ResolveMovieUseCase (and its
          // per-instance memoization cache) is built once per execute() call.
          movieResolverFactory: (): MovieResolverPort =>
            new ResolveMovieUseCase({ resolveMediaByTitle, getMovieDetails }),
          // T-e3: mirrors seriesResolverFactory/movieResolverFactory's
          // per-run scoping (FIX 4) for list-item resolution.
          listItemResolverFactory: (): ListItemResolverPort =>
            new ResolveListItemUseCase({ resolveMediaByExternalId, getOrSyncShow, getMovieDetails }),
          episodeLocator,
          watchWriter,
          favoriteWriter,
          ratingWriter,
          listWriter,
          clock,
        }),
    },
    {
      provide: ResolveImportLocalUseCase,
      inject: [
        ZipArchiveReader,
        ResolveMediaByExternalIdUseCase,
        GetOrSyncShowUseCase,
        ResolveMediaByTitleUseCase,
        GetMovieDetailsUseCase,
        CLOCK,
      ],
      useFactory: (
        archiveReader: ZipArchiveReader,
        resolveMediaByExternalId: ResolveMediaByExternalIdUseCase,
        getOrSyncShow: GetOrSyncShowUseCase,
        resolveMediaByTitle: ResolveMediaByTitleUseCase,
        getMovieDetails: GetMovieDetailsUseCase,
        clock: SystemClock,
      ): ResolveImportLocalUseCase =>
        new ResolveImportLocalUseCase({
          archiveReader,
          seriesResolverFactory: (): SeriesResolverPort =>
            new ResolveSeriesUseCase({ resolveMediaByExternalId, getOrSyncShow }),
          movieResolverFactory: (): MovieResolverPort =>
            new ResolveMovieUseCase({ resolveMediaByTitle, getMovieDetails }),
          listItemResolverFactory: (): ListItemResolverPort =>
            new ResolveListItemUseCase({ resolveMediaByExternalId, getOrSyncShow, getMovieDetails }),
          clock,
        }),
    },
    {
      provide: ImportJobScheduler,
      inject: [ProcessImportJobUseCase, PrismaImportRepository],
      useFactory: (
        processImportJob: ProcessImportJobUseCase,
        repository: PrismaImportRepository,
      ): ImportJobScheduler => new ImportJobScheduler(processImportJob, repository),
    },
  ],
})
export class ImportModule {}

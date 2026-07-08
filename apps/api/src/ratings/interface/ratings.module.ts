import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { CatalogModule } from '../../catalog/interface/catalog.module.js';
import { GetMovieDetailsUseCase } from '../../catalog/application/use-cases/get-movie-details.use-case.js';
import { GetOrSyncShowUseCase } from '../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import { CATALOG_TARGET_LOCATOR, type CatalogTargetLocatorPort } from '../../catalog/application/ports/catalog-target-locator.port.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { DeleteRatingUseCase } from '../application/use-cases/delete-rating.use-case.js';
import { GetRatingUseCase } from '../application/use-cases/get-rating.use-case.js';
import { GetRatingByTargetUseCase } from '../application/use-cases/get-rating-by-target.use-case.js';
import { ListRatingsUseCase } from '../application/use-cases/list-ratings.use-case.js';
import { UpsertRatingUseCase } from '../application/use-cases/upsert-rating.use-case.js';
import { PrismaRatingsRepository } from '../infrastructure/prisma-ratings.repository.js';
import { RatingsController } from './ratings.controller.js';

/**
 * DI composition root for the `ratings` module (mirrors TrackingModule):
 * one `PrismaRatingsRepository` instance, adapted per use-case into the
 * exact port shape each one's spec expects. `UpsertRatingUseCase` /
 * `GetRatingByTargetUseCase` reuse the EXISTING `GetOrSyncShowUseCase` /
 * `GetMovieDetailsUseCase` exported by `CatalogModule` instead of
 * re-implementing TMDB sync, plus the `CATALOG_TARGET_LOCATOR` token (also
 * exported by `CatalogModule`, review Major #2) for season/episode/show/movie
 * lookups by tmdb identity — this module injects that token instead of
 * instantiating `PrismaCatalogCacheRepository` itself, so there is exactly
 * ONE instance of that infrastructure class in the whole app, owned by
 * `CatalogModule`, never a second one built here from a shared `PrismaService`.
 */
@Module({
  imports: [PrismaModule, CatalogModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [RatingsController],
  providers: [
    {
      provide: PrismaRatingsRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaRatingsRepository => new PrismaRatingsRepository(prisma),
    },
    {
      provide: UpsertRatingUseCase,
      inject: [PrismaRatingsRepository, GetOrSyncShowUseCase, GetMovieDetailsUseCase, CATALOG_TARGET_LOCATOR],
      useFactory: (
        repository: PrismaRatingsRepository,
        getOrSyncShow: GetOrSyncShowUseCase,
        getMovieDetails: GetMovieDetailsUseCase,
        catalogReader: CatalogTargetLocatorPort,
      ): UpsertRatingUseCase =>
        new UpsertRatingUseCase({
          ratingRepository: repository,
          getOrSyncShow,
          getMovieDetails,
          seasonReader: { findByShowTmdbAndNumber: (showTmdbId, seasonNumber) => catalogReader.findSeasonByShowTmdbAndNumber(showTmdbId, seasonNumber) },
          episodeReader: {
            findByShowTmdbSeasonEpisode: (showTmdbId, seasonNumber, episodeNumber) =>
              catalogReader.findEpisodeByShowTmdbSeasonEpisode(showTmdbId, seasonNumber, episodeNumber),
          },
        }),
    },
    {
      provide: DeleteRatingUseCase,
      inject: [PrismaRatingsRepository],
      useFactory: (repository: PrismaRatingsRepository): DeleteRatingUseCase =>
        new DeleteRatingUseCase({ ratingRepository: repository }),
    },
    {
      provide: GetRatingUseCase,
      inject: [PrismaRatingsRepository],
      useFactory: (repository: PrismaRatingsRepository): GetRatingUseCase =>
        new GetRatingUseCase({ ratingRepository: repository }),
    },
    {
      provide: GetRatingByTargetUseCase,
      inject: [PrismaRatingsRepository, CATALOG_TARGET_LOCATOR],
      useFactory: (
        repository: PrismaRatingsRepository,
        catalogReader: CatalogTargetLocatorPort,
      ): GetRatingByTargetUseCase =>
        new GetRatingByTargetUseCase({
          ratingRepository: repository,
          showReader: { findByTmdbId: (tmdbId) => catalogReader.findShowByTmdbId(tmdbId) },
          movieReader: { findByTmdbId: (tmdbId) => catalogReader.findMovieByTmdbId(tmdbId) },
          seasonReader: { findByShowTmdbAndNumber: (showTmdbId, seasonNumber) => catalogReader.findSeasonByShowTmdbAndNumber(showTmdbId, seasonNumber) },
          episodeReader: {
            findByShowTmdbSeasonEpisode: (showTmdbId, seasonNumber, episodeNumber) =>
              catalogReader.findEpisodeByShowTmdbSeasonEpisode(showTmdbId, seasonNumber, episodeNumber),
          },
        }),
    },
    {
      provide: ListRatingsUseCase,
      inject: [PrismaRatingsRepository],
      useFactory: (repository: PrismaRatingsRepository): ListRatingsUseCase =>
        new ListRatingsUseCase({ ratingReader: repository }),
    },
  ],
})
export class RatingsModule {}

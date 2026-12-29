import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { CatalogModule } from '../../catalog/interface/catalog.module.js';
import { GetMovieDetailsUseCase } from '../../catalog/application/use-cases/get-movie-details.use-case.js';
import { GetOrSyncShowUseCase } from '../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { CreateTrackedItemUseCase } from '../application/use-cases/create-tracked-item.use-case.js';
import { DeleteTrackedItemUseCase } from '../application/use-cases/delete-tracked-item.use-case.js';
import { GetNextEpisodeUseCase } from '../application/use-cases/get-next-episode.use-case.js';
import { SetSeasonIgnoredUseCase } from '../application/use-cases/set-season-ignored.use-case.js';
import { GetProgressUseCase } from '../application/use-cases/get-progress.use-case.js';
import { GetShowEpisodesViewUseCase } from '../application/use-cases/get-show-episodes-view.use-case.js';
import { GetShowEpisodesViewByTmdbUseCase } from '../application/use-cases/get-show-episodes-view-by-tmdb.use-case.js';
import { GetStatsUseCase } from '../application/use-cases/get-stats.use-case.js';
import { GetTodayActivityUseCase } from '../application/use-cases/get-today-activity.use-case.js';
import { GetUpcomingEpisodesUseCase } from '../application/use-cases/get-upcoming-episodes.use-case.js';
import { GetWatchedEpisodesUseCase } from '../application/use-cases/get-watched-episodes.use-case.js';
import { ListLibraryUseCase } from '../application/use-cases/list-library.use-case.js';
import { MarkEpisodeWatchedUseCase } from '../application/use-cases/mark-episode-watched.use-case.js';
import { MarkSeasonWatchedUseCase } from '../application/use-cases/mark-season-watched.use-case.js';
import { UnmarkSeasonWatchedUseCase } from '../application/use-cases/unmark-season-watched.use-case.js';
import { MarkShowWatchedUseCase } from '../application/use-cases/mark-show-watched.use-case.js';
import { UnmarkShowWatchedUseCase } from '../application/use-cases/unmark-show-watched.use-case.js';
import { MarkUpToEpisodeUseCase } from '../application/use-cases/mark-up-to-episode.use-case.js';
import { UnmarkEpisodeWatchedUseCase } from '../application/use-cases/unmark-episode-watched.use-case.js';
import { UpdateTrackedItemStatusUseCase } from '../application/use-cases/update-tracked-item-status.use-case.js';
import { PrismaTrackingRepository } from '../infrastructure/prisma-tracking.repository.js';
import { SystemClock } from '../infrastructure/system-clock.js';
import { TrackingController } from './tracking.controller.js';

/**
 * Small adapter so every reader-port that only needs `findById` (update-
 * status, delete, next-episode, mark-season, mark-up-to, progress) shares
 * one shape instead of five near-identical inline object literals below.
 */
function trackedItemReader(
  repository: PrismaTrackingRepository,
): { findById: (id: string, userId: string) => ReturnType<PrismaTrackingRepository['findTrackedItemById']> } {
  return { findById: (id: string, userId: string) => repository.findTrackedItemById(id, userId) };
}

/**
 * DI composition root for the `tracking` module (mirrors CatalogModule/
 * AccountModule): one `PrismaTrackingRepository` instance, adapted per
 * use-case into the exact port shape each one's spec expects (structural
 * objects, no extra adapter classes needed — mirrors how
 * `GetShowAggregateUseCase`/`GetMovieAggregateUseCase` are wired against
 * `PrismaCatalogCacheRepository` in catalog.module.ts). `CreateTrackedItemUseCase`
 * reuses the EXISTING `GetOrSyncShowUseCase`/`GetMovieDetailsUseCase` exported
 * by `CatalogModule` instead of re-implementing TMDB sync.
 */
@Module({
  imports: [PrismaModule, CatalogModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [TrackingController],
  providers: [
    {
      provide: PrismaTrackingRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaTrackingRepository => new PrismaTrackingRepository(prisma),
    },
    { provide: SystemClock, useFactory: (): SystemClock => new SystemClock() },
    {
      provide: CreateTrackedItemUseCase,
      inject: [PrismaTrackingRepository, GetOrSyncShowUseCase, GetMovieDetailsUseCase],
      useFactory: (
        repository: PrismaTrackingRepository,
        getOrSyncShow: GetOrSyncShowUseCase,
        getMovieDetails: GetMovieDetailsUseCase,
      ): CreateTrackedItemUseCase =>
        new CreateTrackedItemUseCase({
          trackedItemRepository: {
            findByUserAndShow: (userId, showId) => repository.findTrackedItemByUserAndShow(userId, showId),
            findByUserAndMovie: (userId, movieId) => repository.findTrackedItemByUserAndMovie(userId, movieId),
            create: (input) => repository.createTrackedItem(input),
          },
          getOrSyncShow,
          getMovieDetails,
        }),
    },
    {
      provide: UpdateTrackedItemStatusUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): UpdateTrackedItemStatusUseCase =>
        new UpdateTrackedItemStatusUseCase({
          trackedItemRepository: {
            ...trackedItemReader(repository),
            updateStatus: (trackedItemId, status) => repository.updateTrackedItemStatus(trackedItemId, status),
          },
          tmdbIdReader: { findTmdbId: (record) => repository.findTrackedItemTmdbId(record) },
        }),
    },
    {
      provide: DeleteTrackedItemUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): DeleteTrackedItemUseCase =>
        new DeleteTrackedItemUseCase({
          trackedItemRepository: {
            ...trackedItemReader(repository),
            delete: (trackedItemId) => repository.deleteTrackedItem(trackedItemId),
          },
          episodeWatchAdmin: {
            deleteAllForTrackedItem: (trackedItemId) =>
              repository.deleteAllEpisodeWatchesForTrackedItem(trackedItemId),
          },
        }),
    },
    {
      provide: MarkEpisodeWatchedUseCase,
      inject: [PrismaTrackingRepository, SystemClock],
      useFactory: (repository: PrismaTrackingRepository, clock: SystemClock): MarkEpisodeWatchedUseCase =>
        new MarkEpisodeWatchedUseCase({
          episodeReader: { findById: (episodeId) => repository.findEpisodeById(episodeId) },
          episodeWatchRepository: { markEpisodeWatched: (input) => repository.markEpisodeWatched(input) },
          clock,
        }),
    },
    {
      provide: UnmarkEpisodeWatchedUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): UnmarkEpisodeWatchedUseCase =>
        new UnmarkEpisodeWatchedUseCase({
          episodeReader: { findById: (episodeId) => repository.findEpisodeById(episodeId) },
          episodeWatchRepository: {
            delete: (userId, episodeId) => repository.deleteEpisodeWatch(userId, episodeId),
          },
        }),
    },
    {
      provide: GetNextEpisodeUseCase,
      inject: [PrismaTrackingRepository, SystemClock],
      useFactory: (repository: PrismaTrackingRepository, clock: SystemClock): GetNextEpisodeUseCase =>
        new GetNextEpisodeUseCase({
          trackedItemReader: trackedItemReader(repository),
          episodeReader: { findAllByShowId: (showId) => repository.findEpisodesByShowId(showId) },
          episodeWatchReader: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
          },
          clock,
        }),
    },
    {
      provide: GetWatchedEpisodesUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): GetWatchedEpisodesUseCase =>
        new GetWatchedEpisodesUseCase({
          trackedItemReader: trackedItemReader(repository),
          watchReader: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
          },
        }),
    },
    {
      provide: GetShowEpisodesViewUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): GetShowEpisodesViewUseCase =>
        new GetShowEpisodesViewUseCase({
          trackedItemReader: trackedItemReader(repository),
          episodesReader: {
            findEpisodesByShow: async (showId) =>
              (await repository.findEpisodesByShowId(showId)).map((episode) => ({ ...episode, title: episode.title ?? null })),
          },
          watchReader: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
          },
        }),
    },
    {
      provide: GetShowEpisodesViewByTmdbUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): GetShowEpisodesViewByTmdbUseCase =>
        new GetShowEpisodesViewByTmdbUseCase({
          showReader: { findShowIdByTmdbId: (tmdbId) => repository.findShowIdByTmdbId(tmdbId) },
          episodesReader: {
            findEpisodesByShow: async (showId) =>
              (await repository.findEpisodesByShowId(showId)).map((episode) => ({ ...episode, title: episode.title ?? null })),
          },
          watchReader: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
          },
        }),
    },
    {
      provide: MarkSeasonWatchedUseCase,
      inject: [PrismaTrackingRepository, SystemClock],
      useFactory: (repository: PrismaTrackingRepository, clock: SystemClock): MarkSeasonWatchedUseCase =>
        new MarkSeasonWatchedUseCase({
          trackedItemReader: trackedItemReader(repository),
          episodeReader: {
            findBySeasonNumber: (showId, seasonNumber) => repository.findEpisodesBySeasonNumber(showId, seasonNumber),
          },
          episodeWatchRepository: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
            markManyWatched: (input) => repository.markManyWatched(input),
          },
          clock,
        }),
    },
    {
      provide: UnmarkSeasonWatchedUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): UnmarkSeasonWatchedUseCase =>
        new UnmarkSeasonWatchedUseCase({
          trackedItemReader: trackedItemReader(repository),
          episodeReader: {
            findBySeasonNumber: (showId, seasonNumber) => repository.findEpisodesBySeasonNumber(showId, seasonNumber),
          },
          episodeWatchRepository: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
            deleteManyWatched: (input) => repository.deleteManyWatched(input),
          },
        }),
    },
    {
      provide: MarkShowWatchedUseCase,
      inject: [PrismaTrackingRepository, SystemClock],
      useFactory: (repository: PrismaTrackingRepository, clock: SystemClock): MarkShowWatchedUseCase =>
        new MarkShowWatchedUseCase({
          trackedItemReader: trackedItemReader(repository),
          episodeReader: { findAllByShowId: (showId) => repository.findEpisodesByShowId(showId) },
          episodeWatchRepository: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
            markManyWatched: (input) => repository.markManyWatched(input),
          },
          clock,
        }),
    },
    {
      provide: UnmarkShowWatchedUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): UnmarkShowWatchedUseCase =>
        new UnmarkShowWatchedUseCase({
          trackedItemReader: trackedItemReader(repository),
          episodeReader: { findAllByShowId: (showId) => repository.findEpisodesByShowId(showId) },
          episodeWatchRepository: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
            deleteManyWatched: (input) => repository.deleteManyWatched(input),
          },
        }),
    },
    {
      provide: MarkUpToEpisodeUseCase,
      inject: [PrismaTrackingRepository, SystemClock],
      useFactory: (repository: PrismaTrackingRepository, clock: SystemClock): MarkUpToEpisodeUseCase =>
        new MarkUpToEpisodeUseCase({
          trackedItemReader: trackedItemReader(repository),
          episodeReader: { findAllByShowId: (showId) => repository.findEpisodesByShowId(showId) },
          episodeWatchRepository: {
            findWatchedEpisodeIds: (userId, showId) => repository.findWatchedEpisodeIds(userId, showId),
            markManyWatched: (input) => repository.markManyWatched(input),
          },
          clock,
        }),
    },
    {
      provide: SetSeasonIgnoredUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository) => new SetSeasonIgnoredUseCase(repository),
    },
    {
      provide: GetProgressUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): GetProgressUseCase =>
        new GetProgressUseCase({
          trackedItemReader: trackedItemReader(repository),
          episodeCountReader: { countByShowId: (showId, ignored) => repository.countEpisodesByShowId(showId, ignored) },
          watchCountReader: {
            countWatchedByUserAndShow: (userId, showId, ignored) => repository.countWatchedEpisodesByUserAndShow(userId, showId, ignored),
          },
        }),
    },
    {
      provide: ListLibraryUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): ListLibraryUseCase =>
        new ListLibraryUseCase({ libraryReader: { findPage: (input) => repository.findLibraryPage(input) } }),
    },
    {
      provide: GetStatsUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): GetStatsUseCase =>
        new GetStatsUseCase({ statsReader: { readStats: (userId) => repository.readStats(userId) } }),
    },
    {
      provide: GetTodayActivityUseCase,
      inject: [PrismaTrackingRepository],
      useFactory: (repository: PrismaTrackingRepository): GetTodayActivityUseCase =>
        new GetTodayActivityUseCase({
          activityReader: { readTodayActivity: (userId, since) => repository.readTodayActivity(userId, since) },
        }),
    },
    {
      provide: GetUpcomingEpisodesUseCase,
      inject: [PrismaTrackingRepository, SystemClock],
      useFactory: (repository: PrismaTrackingRepository, clock: SystemClock): GetUpcomingEpisodesUseCase =>
        new GetUpcomingEpisodesUseCase({
          upcomingReader: { findUpcoming: (input) => repository.findUpcomingEpisodes(input) },
          clock,
        }),
    },
  ],
  exports: [ListLibraryUseCase, CreateTrackedItemUseCase, UpdateTrackedItemStatusUseCase],
})
export class TrackingModule {}

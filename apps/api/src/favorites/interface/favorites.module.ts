import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { CatalogModule } from '../../catalog/interface/catalog.module.js';
import { GetMovieDetailsUseCase } from '../../catalog/application/use-cases/get-movie-details.use-case.js';
import { GetOrSyncShowUseCase } from '../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { AddFavoriteUseCase } from '../application/use-cases/add-favorite.use-case.js';
import { ListFavoritesUseCase } from '../application/use-cases/list-favorites.use-case.js';
import { RemoveFavoriteUseCase } from '../application/use-cases/remove-favorite.use-case.js';
import { PrismaFavoritesRepository } from '../infrastructure/prisma-favorites.repository.js';
import { FavoritesController } from './favorites.controller.js';

/**
 * DI composition root for the `favorites` module (mirrors TrackingModule):
 * one `PrismaFavoritesRepository` instance, adapted per use-case into the
 * exact port shape each one's spec expects. `AddFavoriteUseCase` reuses the
 * EXISTING `GetOrSyncShowUseCase`/`GetMovieDetailsUseCase` exported by
 * `CatalogModule` instead of re-implementing TMDB sync.
 */
@Module({
  imports: [PrismaModule, CatalogModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [FavoritesController],
  providers: [
    {
      provide: PrismaFavoritesRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaFavoritesRepository => new PrismaFavoritesRepository(prisma),
    },
    {
      provide: AddFavoriteUseCase,
      inject: [PrismaFavoritesRepository, GetOrSyncShowUseCase, GetMovieDetailsUseCase],
      useFactory: (
        repository: PrismaFavoritesRepository,
        getOrSyncShow: GetOrSyncShowUseCase,
        getMovieDetails: GetMovieDetailsUseCase,
      ): AddFavoriteUseCase =>
        new AddFavoriteUseCase({
          favoriteRepository: { create: (input) => repository.create(input) },
          getOrSyncShow,
          getMovieDetails,
        }),
    },
    {
      provide: RemoveFavoriteUseCase,
      inject: [PrismaFavoritesRepository],
      useFactory: (repository: PrismaFavoritesRepository): RemoveFavoriteUseCase =>
        new RemoveFavoriteUseCase({
          favoriteRepository: {
            findById: (favoriteId, userId) => repository.findById(favoriteId, userId),
            delete: (favoriteId) => repository.delete(favoriteId),
          },
        }),
    },
    {
      provide: ListFavoritesUseCase,
      inject: [PrismaFavoritesRepository],
      useFactory: (repository: PrismaFavoritesRepository): ListFavoritesUseCase =>
        new ListFavoritesUseCase({ favoritesReader: { findAll: (userId) => repository.findAllForUser(userId) } }),
    },
  ],
})
export class FavoritesModule {}

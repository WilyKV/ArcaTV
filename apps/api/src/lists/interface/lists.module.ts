import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';

import { AccountModule } from '../../account/interface/account.module.js';
import { CatalogModule } from '../../catalog/interface/catalog.module.js';
import { GetMovieDetailsUseCase } from '../../catalog/application/use-cases/get-movie-details.use-case.js';
import { GetOrSyncShowUseCase } from '../../catalog/application/use-cases/get-or-sync-show.use-case.js';
import { PrismaModule } from '../../common/prisma/prisma.module.js';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { AddListItemUseCase } from '../application/use-cases/add-list-item.use-case.js';
import { CreateListUseCase } from '../application/use-cases/create-list.use-case.js';
import { DeleteListUseCase } from '../application/use-cases/delete-list.use-case.js';
import { GetListUseCase } from '../application/use-cases/get-list.use-case.js';
import { ListListsUseCase } from '../application/use-cases/list-lists.use-case.js';
import { RemoveListItemUseCase } from '../application/use-cases/remove-list-item.use-case.js';
import { RenameListUseCase } from '../application/use-cases/rename-list.use-case.js';
import { ReorderListItemsUseCase } from '../application/use-cases/reorder-list-items.use-case.js';
import { PrismaListsRepository } from '../infrastructure/prisma-lists.repository.js';
import { MarathonShareCatalog } from '../sharing/marathon-share-catalog.js';
import { MarathonShareManagementController, PublicMarathonSharesController } from '../sharing/marathon-shares.controller.js';
import { MarathonSharesService } from '../sharing/marathon-shares.service.js';
import { ListsController } from './lists.controller.js';

/**
 * Small adapter so every port that only needs `findById` shares one shape
 * instead of repeating the same inline object literal below — mirrors
 * tracking.module.ts's `trackedItemReader`.
 */
function listReader(
  repository: PrismaListsRepository,
): { findById: (id: string, userId: string) => ReturnType<PrismaListsRepository['findListById']> } {
  return { findById: (id: string, userId: string) => repository.findListById(id, userId) };
}

/**
 * DI composition root for the `lists` module (mirrors TrackingModule/
 * FavoritesModule): one `PrismaListsRepository` instance, adapted per
 * use-case into the exact port shape each one's spec expects.
 * `AddListItemUseCase` reuses the EXISTING `GetOrSyncShowUseCase`/
 * `GetMovieDetailsUseCase` exported by `CatalogModule`.
 */
@Module({
  imports: [PrismaModule, AccountModule, CatalogModule, ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [ListsController, MarathonShareManagementController, PublicMarathonSharesController],
  providers: [
    MarathonShareCatalog,
    MarathonSharesService,
    {
      provide: PrismaListsRepository,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaListsRepository => new PrismaListsRepository(prisma),
    },
    {
      provide: CreateListUseCase,
      inject: [PrismaListsRepository],
      useFactory: (repository: PrismaListsRepository): CreateListUseCase =>
        new CreateListUseCase({
          listRepository: {
            findByUserAndNameCaseInsensitive: (userId, name) =>
              repository.findListByUserAndNameCaseInsensitive(userId, name),
            create: (input) => repository.createList(input),
          },
        }),
    },
    {
      provide: RenameListUseCase,
      inject: [PrismaListsRepository],
      useFactory: (repository: PrismaListsRepository): RenameListUseCase =>
        new RenameListUseCase({
          listRepository: {
            ...listReader(repository),
            findByUserAndNameCaseInsensitive: (userId, name, excludeListId) =>
              repository.findListByUserAndNameCaseInsensitive(userId, name, excludeListId),
            update: (listId, input) => repository.updateList(listId, input),
          },
          listItemsCounter: { countForList: (listId) => repository.countItemsForList(listId) },
        }),
    },
    {
      provide: DeleteListUseCase,
      inject: [PrismaListsRepository],
      useFactory: (repository: PrismaListsRepository): DeleteListUseCase =>
        new DeleteListUseCase({
          listRepository: { ...listReader(repository), delete: (listId) => repository.deleteList(listId) },
        }),
    },
    {
      provide: ListListsUseCase,
      inject: [PrismaListsRepository],
      useFactory: (repository: PrismaListsRepository): ListListsUseCase =>
        new ListListsUseCase({ listsReader: { findAllForUser: (userId, viewing) => repository.findListsForUser(userId, viewing) } }),
    },
    {
      provide: GetListUseCase,
      inject: [PrismaListsRepository],
      useFactory: (repository: PrismaListsRepository): GetListUseCase =>
        new GetListUseCase({
          listRepository: listReader(repository),
          listItemsReader: { findAllForList: (listId, userId) => repository.findListItemsForList(listId, userId) },
        }),
    },
    {
      provide: AddListItemUseCase,
      inject: [PrismaListsRepository, GetOrSyncShowUseCase, GetMovieDetailsUseCase],
      useFactory: (
        repository: PrismaListsRepository,
        getOrSyncShow: GetOrSyncShowUseCase,
        getMovieDetails: GetMovieDetailsUseCase,
      ): AddListItemUseCase =>
        new AddListItemUseCase({
          listRepository: listReader(repository),
          listItemRepository: { create: (input) => repository.createListItem(input) },
          getOrSyncShow,
          getMovieDetails,
        }),
    },
    {
      provide: RemoveListItemUseCase,
      inject: [PrismaListsRepository],
      useFactory: (repository: PrismaListsRepository): RemoveListItemUseCase =>
        new RemoveListItemUseCase({
          listRepository: listReader(repository),
          listItemRepository: {
            findById: (itemId, listId) => repository.findListItemById(itemId, listId),
            delete: (itemId) => repository.deleteListItem(itemId),
          },
        }),
    },
    {
      provide: ReorderListItemsUseCase,
      inject: [PrismaListsRepository],
      useFactory: (repository: PrismaListsRepository): ReorderListItemsUseCase =>
        new ReorderListItemsUseCase({
          listRepository: listReader(repository),
          listItemRepository: {
            findAllIdsForList: (listId) => repository.findAllListItemIdsForList(listId),
            reorder: (listId, plan) => repository.reorderListItems(listId, plan),
          },
        }),
    },
  ],
  exports: [ListListsUseCase, GetListUseCase, CreateListUseCase, AddListItemUseCase, RemoveListItemUseCase, ReorderListItemsUseCase],
})
export class ListsModule {}

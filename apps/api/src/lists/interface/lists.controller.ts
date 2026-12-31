import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Res, UseFilters, UseGuards } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  listDetailResponseSchema,
  listItemResponseSchema,
  listListsResponseSchema,
  listResponseSchema,
  type ListDetailResponse,
  type ListItemResponse,
  type ListListsResponse,
  type ListResponse,
} from '@arcatv/shared';
import type { Response } from 'express';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { AddListItemUseCase } from '../application/use-cases/add-list-item.use-case.js';
import { CreateListUseCase } from '../application/use-cases/create-list.use-case.js';
import { DeleteListUseCase } from '../application/use-cases/delete-list.use-case.js';
import { GetListUseCase, type GetListResult } from '../application/use-cases/get-list.use-case.js';
import { ListListsUseCase } from '../application/use-cases/list-lists.use-case.js';
import { RemoveListItemUseCase } from '../application/use-cases/remove-list-item.use-case.js';
import { RenameListUseCase } from '../application/use-cases/rename-list.use-case.js';
import { ReorderListItemsUseCase } from '../application/use-cases/reorder-list-items.use-case.js';
import type { ListRecord } from '../application/list.js';
import { AddListItemDto } from './dto/add-list-item.dto.js';
import { CreateListDto } from './dto/create-list.dto.js';
import { ListDetailResponseDto } from './dto/list-detail-response.dto.js';
import { ListIdParamDto } from './dto/list-id-param.dto.js';
import { ListItemIdParamDto } from './dto/list-item-id-param.dto.js';
import { ListListsResponseDto } from './dto/list-lists-response.dto.js';
import { ListListsQueryDto } from './dto/list-lists-query.dto.js';
import { ListResponseDto } from './dto/list-response.dto.js';
import { ListsProblemDetailsDto } from './dto/lists-problem-details.dto.js';
import { RenameListDto } from './dto/rename-list.dto.js';
import { ReorderListItemsDto } from './dto/reorder-list-items.dto.js';
import { ListsErrorFilter } from './lists-error.filter.js';

function toListResponse(list: ListRecord, itemCount: number): ListResponse {
  return listResponseSchema.parse({
    id: list.id,
    name: list.name,
    description: list.description,
    ...(list.coverImage != null ? { coverImage: list.coverImage } : {}),
    itemCount,
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
  });
}

function toListDetailResponse(result: GetListResult): ListDetailResponse {
  return listDetailResponseSchema.parse({
    id: result.list.id,
    name: result.list.name,
    description: result.list.description,
    ...(result.list.coverImage != null ? { coverImage: result.list.coverImage } : {}),
    createdAt: result.list.createdAt.toISOString(),
    updatedAt: result.list.updatedAt.toISOString(),
    items: result.items.map((item) => ({
      id: item.itemId,
      mediaType: item.mediaType,
      tmdbId: item.tmdbId,
      title: item.title,
      ...(item.frenchTitle !== undefined ? { frenchTitle: item.frenchTitle } : {}),
      ...(item.seasonNumber !== undefined ? { seasonNumber: item.seasonNumber } : {}),
      ...(item.viewing !== undefined ? { viewing: item.viewing } : {}),
      posterPath: item.posterPath,
      position: item.position,
      addedAt: item.addedAt.toISOString(),
    })),
  });
}

/**
 * Thin HTTP boundary over the lists use-cases (mirrors TrackingController/
 * FavoritesController): validation is delegated to Zod DTOs (`dto/`) run by
 * the global `ZodValidationPipe`, error translation to `ListsErrorFilter`
 * (`@UseFilters`). NOT `@Public()` — every route below requires the global
 * `JwtAuthGuard`'s bearer token, and `userId` is read exclusively from
 * `@CurrentUser()`, never the body/query/path.
 */
@ApiTags('lists')
@Controller('lists')
@UseFilters(ListsErrorFilter)
export class ListsController {
  constructor(
    private readonly createListUseCase: CreateListUseCase,
    private readonly renameListUseCase: RenameListUseCase,
    private readonly deleteListUseCase: DeleteListUseCase,
    private readonly listListsUseCase: ListListsUseCase,
    private readonly getListUseCase: GetListUseCase,
    private readonly addListItemUseCase: AddListItemUseCase,
    private readonly removeListItemUseCase: RemoveListItemUseCase,
    private readonly reorderListItemsUseCase: ReorderListItemsUseCase,
  ) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'lists-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true, 'tracking-mutation': true, 'favorites-mutation': true, 'ratings-mutation': true, 'import-mutation': true })
  @ApiResponse({ status: 201, type: ListResponseDto, description: 'A new list was created.' })
  @ApiResponse({ status: 400, type: ListsProblemDetailsDto, description: 'Invalid name/description.' })
  @ApiResponse({ status: 409, type: ListsProblemDetailsDto, description: 'A list with this name already exists.' })
  async createList(
    @CurrentUser() userId: string,
    @Body() body: CreateListDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ListResponse> {
    const list = await this.createListUseCase.execute({
      userId,
      name: body.name,
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.coverImage !== undefined ? { coverImage: body.coverImage } : {}),
    });
    response.status(HttpStatus.CREATED);
    return toListResponse(list, 0);
  }

  @Get()
  @ApiResponse({ status: 200, type: ListListsResponseDto, description: "The caller's lists (summary)." })
  async listLists(@CurrentUser() userId: string, @Query() query: ListListsQueryDto): Promise<ListListsResponse> {
    const result = await this.listListsUseCase.execute({
      userId, includeProgress: query.progress === 'true', includeDuration: query.duration === 'true',
    });
    return listListsResponseSchema.parse({
      items: result.items.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        ...(item.coverImage !== undefined ? { coverImage: item.coverImage } : {}),
        itemCount: item.itemCount,
        ...(item.progress !== undefined ? { progress: item.progress } : {}),
        ...(item.duration !== undefined ? { duration: item.duration } : {}),
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
    });
  }

  @Get(':listId')
  @ApiResponse({ status: 200, type: ListDetailResponseDto, description: 'One list with its items (position ASC).' })
  @ApiResponse({
    status: 404,
    type: ListsProblemDetailsDto,
    description: "No such list, or it doesn't belong to the caller (code LIST_NOT_FOUND).",
  })
  async getList(@CurrentUser() userId: string, @Param() params: ListIdParamDto): Promise<ListDetailResponse> {
    const result = await this.getListUseCase.execute({ userId, listId: params.listId });
    return toListDetailResponse(result);
  }

  @Patch(':listId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'lists-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true, 'tracking-mutation': true, 'favorites-mutation': true, 'ratings-mutation': true, 'import-mutation': true })
  @ApiResponse({ status: 200, type: ListResponseDto, description: 'The list was renamed/redescribed.' })
  @ApiResponse({ status: 404, type: ListsProblemDetailsDto, description: 'No such list (code LIST_NOT_FOUND).' })
  @ApiResponse({ status: 409, type: ListsProblemDetailsDto, description: 'A DIFFERENT list already has this name.' })
  async renameList(
    @CurrentUser() userId: string,
    @Param() params: ListIdParamDto,
    @Body() body: RenameListDto,
  ): Promise<ListResponse> {
    const result = await this.renameListUseCase.executeDetailed({
      userId,
      listId: params.listId,
      name: body.name,
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.coverImage !== undefined ? { coverImage: body.coverImage } : {}),
    });
    return toListResponse(result.list, result.itemCount);
  }

  @Delete(':listId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'lists-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true, 'tracking-mutation': true, 'favorites-mutation': true, 'ratings-mutation': true, 'import-mutation': true })
  @ApiResponse({ status: 204, description: 'The list (and its items, cascading) was deleted.' })
  @ApiResponse({ status: 404, type: ListsProblemDetailsDto, description: 'No such list (code LIST_NOT_FOUND).' })
  async deleteList(@CurrentUser() userId: string, @Param() params: ListIdParamDto): Promise<void> {
    await this.deleteListUseCase.execute({ userId, listId: params.listId });
  }

  @Post(':listId/items')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'lists-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true, 'tracking-mutation': true, 'favorites-mutation': true, 'ratings-mutation': true, 'import-mutation': true })
  @ApiResponse({ status: 201, description: 'A new item was added to the list.' })
  @ApiResponse({ status: 200, description: 'The item was already in the list — idempotent re-add.' })
  @ApiResponse({ status: 400, type: ListsProblemDetailsDto, description: 'Invalid tmdbId/mediaType.' })
  @ApiResponse({
    status: 404,
    type: ListsProblemDetailsDto,
    description: "No such list (code LIST_NOT_FOUND), or no such film, series, or season (code MEDIA_NOT_FOUND).",
  })
  @ApiResponse({ status: 503, type: ListsProblemDetailsDto, description: 'TMDB is unreachable.' })
  async addListItem(
    @CurrentUser() userId: string,
    @Param() params: ListIdParamDto,
    @Body() body: AddListItemDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ListItemResponse> {
    const { record, created } = await this.addListItemUseCase.executeDetailed({
      userId,
      listId: params.listId,
      ...body,
    });
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return listItemResponseSchema.parse({
      id: record.id,
      mediaType: body.mediaType,
      tmdbId: body.tmdbId,
      title: record.title ?? '',
      ...(record.frenchTitle != null ? { frenchTitle: record.frenchTitle } : {}),
      ...(record.seasonNumber !== undefined ? { seasonNumber: record.seasonNumber } : {}),
      posterPath: record.posterPath ?? null,
      position: record.position,
      addedAt: record.addedAt.toISOString(),
    });
  }

  @Delete(':listId/items/:itemId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'lists-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true, 'tracking-mutation': true, 'favorites-mutation': true, 'ratings-mutation': true, 'import-mutation': true })
  @ApiResponse({ status: 204, description: 'The item was removed from the list.' })
  @ApiResponse({
    status: 404,
    type: ListsProblemDetailsDto,
    description: 'No such list, or no such item within it (code LIST_NOT_FOUND / LIST_ITEM_NOT_FOUND).',
  })
  async removeListItem(@CurrentUser() userId: string, @Param() params: ListItemIdParamDto): Promise<void> {
    await this.removeListItemUseCase.execute({ userId, listId: params.listId, itemId: params.itemId });
  }

  @Post(':listId/reorder')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'lists-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true, 'tracking-mutation': true, 'favorites-mutation': true, 'ratings-mutation': true, 'import-mutation': true })
  @ApiResponse({ status: 200, type: ListDetailResponseDto, description: 'The list, with items in the new order.' })
  @ApiResponse({
    status: 400,
    type: ListsProblemDetailsDto,
    description: 'Malformed body, or orderedItemIds is not a valid permutation (code LIST_REORDER_INVALID).',
  })
  @ApiResponse({ status: 404, type: ListsProblemDetailsDto, description: 'No such list, or an unknown item id.' })
  async reorderListItems(
    @CurrentUser() userId: string,
    @Param() params: ListIdParamDto,
    @Body() body: ReorderListItemsDto,
  ): Promise<ListDetailResponse> {
    await this.reorderListItemsUseCase.execute({
      userId,
      listId: params.listId,
      orderedItemIds: body.orderedItemIds,
    });
    const result = await this.getListUseCase.execute({ userId, listId: params.listId });
    return toListDetailResponse(result);
  }
}

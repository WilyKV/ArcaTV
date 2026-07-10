import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Res, UseFilters, UseGuards } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  favoriteResponseSchema,
  listFavoritesResponseSchema,
  type FavoriteResponse,
  type ListFavoritesResponse,
} from '@bingelog/shared';
import type { Response } from 'express';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { AddFavoriteUseCase } from '../application/use-cases/add-favorite.use-case.js';
import { ListFavoritesUseCase } from '../application/use-cases/list-favorites.use-case.js';
import { RemoveFavoriteUseCase } from '../application/use-cases/remove-favorite.use-case.js';
import { AddFavoriteDto } from './dto/add-favorite.dto.js';
import { FavoriteIdParamDto } from './dto/favorite-id-param.dto.js';
import { FavoriteResponseDto } from './dto/favorite-response.dto.js';
import { FavoritesProblemDetailsDto } from './dto/favorites-problem-details.dto.js';
import { ListFavoritesResponseDto } from './dto/list-favorites-response.dto.js';
import { FavoritesErrorFilter } from './favorites-error.filter.js';

/**
 * Thin HTTP boundary over the favorites use-cases (mirrors TrackingController):
 * validation is delegated to Zod DTOs (`dto/`) run by the global
 * `ZodValidationPipe`, error translation to `FavoritesErrorFilter`
 * (`@UseFilters`). NOT `@Public()` — every route below requires the global
 * `JwtAuthGuard`'s bearer token, and `userId` is read exclusively from
 * `@CurrentUser()`, never the body/query/path.
 */
@ApiTags('favorites')
@Controller('favorites')
@UseFilters(FavoritesErrorFilter)
export class FavoritesController {
  constructor(
    private readonly addFavoriteUseCase: AddFavoriteUseCase,
    private readonly removeFavoriteUseCase: RemoveFavoriteUseCase,
    private readonly listFavoritesUseCase: ListFavoritesUseCase,
  ) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'favorites-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'tracking-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiResponse({ status: 201, type: FavoriteResponseDto, description: 'A new favorite was created.' })
  @ApiResponse({
    status: 200,
    type: FavoriteResponseDto,
    description: 'The (tmdbId, mediaType) pair was already favorited by this user — idempotent re-add.',
  })
  @ApiResponse({ status: 400, type: FavoritesProblemDetailsDto, description: 'Invalid tmdbId/mediaType.' })
  @ApiResponse({
    status: 404,
    type: FavoritesProblemDetailsDto,
    description: 'No such show/movie on TMDB (code MEDIA_NOT_FOUND).',
  })
  @ApiResponse({
    status: 503,
    type: FavoritesProblemDetailsDto,
    description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).',
  })
  async addFavorite(
    @CurrentUser() userId: string,
    @Body() body: AddFavoriteDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<FavoriteResponse> {
    const { record, created } = await this.addFavoriteUseCase.executeDetailed({
      userId,
      tmdbId: body.tmdbId,
      mediaType: body.mediaType,
    });
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return favoriteResponseSchema.parse({
      id: record.id,
      mediaType: body.mediaType,
      tmdbId: body.tmdbId,
      title: record.title ?? '',
      posterPath: record.posterPath ?? null,
      createdAt: record.createdAt.toISOString(),
    });
  }

  @Get()
  @ApiResponse({ status: 200, type: ListFavoritesResponseDto, description: "The caller's favorites, enriched." })
  async listFavorites(@CurrentUser() userId: string): Promise<ListFavoritesResponse> {
    const result = await this.listFavoritesUseCase.execute({ userId });
    return listFavoritesResponseSchema.parse({
      items: result.items.map((item) => ({
        id: item.id,
        mediaType: item.mediaType,
        tmdbId: item.tmdbId,
        title: item.title,
        posterPath: item.posterPath,
        createdAt: item.createdAt.toISOString(),
      })),
    });
  }

  @Delete(':favoriteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'favorites-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'tracking-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiResponse({ status: 204, description: 'The favorite was removed.' })
  @ApiResponse({
    status: 404,
    type: FavoritesProblemDetailsDto,
    description: "No such favorite, or it doesn't belong to the caller (code FAVORITE_NOT_FOUND).",
  })
  async removeFavorite(@CurrentUser() userId: string, @Param() params: FavoriteIdParamDto): Promise<void> {
    await this.removeFavoriteUseCase.execute({ userId, favoriteId: params.favoriteId });
  }
}

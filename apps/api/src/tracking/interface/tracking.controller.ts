import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Res, UseFilters, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  bulkMarkWatchedResponseSchema,
  episodeWatchResponseSchema,
  libraryResponseSchema,
  nextEpisodeResponseSchema,
  progressResponseSchema,
  trackedItemResponseSchema,
  type BulkMarkWatchedResponse,
  type EpisodeWatchResponse,
  type LibraryResponse,
  type NextEpisodeResponse,
  type ProgressResponse,
  type TrackedItemResponse,
} from '@bingelog/shared';
import type { Response } from 'express';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { CreateTrackedItemUseCase } from '../application/use-cases/create-tracked-item.use-case.js';
import { DeleteTrackedItemUseCase } from '../application/use-cases/delete-tracked-item.use-case.js';
import { GetNextEpisodeUseCase } from '../application/use-cases/get-next-episode.use-case.js';
import { GetProgressUseCase } from '../application/use-cases/get-progress.use-case.js';
import { ListLibraryUseCase } from '../application/use-cases/list-library.use-case.js';
import { MarkEpisodeWatchedUseCase } from '../application/use-cases/mark-episode-watched.use-case.js';
import { MarkSeasonWatchedUseCase } from '../application/use-cases/mark-season-watched.use-case.js';
import { MarkUpToEpisodeUseCase } from '../application/use-cases/mark-up-to-episode.use-case.js';
import { UnmarkEpisodeWatchedUseCase } from '../application/use-cases/unmark-episode-watched.use-case.js';
import { UpdateTrackedItemStatusUseCase } from '../application/use-cases/update-tracked-item-status.use-case.js';
import type { TrackedItemRecord } from '../application/tracked-item.js';
import { PrismaTrackingRepository } from '../infrastructure/prisma-tracking.repository.js';
import { toDateOnlyString } from './date.util.js';
import { AddTrackedItemDto } from './dto/add-tracked-item.dto.js';
import { EpisodeIdParamDto } from './dto/episode-id-param.dto.js';
import { LibraryQueryDto } from './dto/library-query.dto.js';
import { MarkEpisodeWatchedBodyDto } from './dto/mark-episode-watched-body.dto.js';
import { MarkSeasonWatchedParamDto } from './dto/mark-season-watched-param.dto.js';
import { MarkUpToEpisodeParamDto } from './dto/mark-up-to-episode-param.dto.js';
import { TrackedItemIdParamDto } from './dto/tracked-item-id-param.dto.js';
import { UpdateTrackedItemStatusDto } from './dto/update-tracked-item-status.dto.js';
import { TrackingErrorFilter } from './tracking-error.filter.js';

/**
 * Thin HTTP boundary over the tracking use-cases (mirrors CatalogController/
 * AccountController): validation is delegated to Zod DTOs (`dto/`) run by the
 * global `ZodValidationPipe`, error translation to `TrackingErrorFilter`
 * (`@UseFilters`). NOT `@Public()` — every route below requires the global
 * `JwtAuthGuard`'s bearer token, and `userId` is read exclusively from
 * `@CurrentUser()` (the JWT `sub` claim), never the body/query/path — see
 * apps/api/test/tracking-isolation.e2e-spec.ts.
 */
@ApiTags('tracking')
@Controller('tracking')
@UseFilters(TrackingErrorFilter)
export class TrackingController {
  constructor(
    private readonly createTrackedItemUseCase: CreateTrackedItemUseCase,
    private readonly updateTrackedItemStatusUseCase: UpdateTrackedItemStatusUseCase,
    private readonly deleteTrackedItemUseCase: DeleteTrackedItemUseCase,
    private readonly getProgressUseCase: GetProgressUseCase,
    private readonly getNextEpisodeUseCase: GetNextEpisodeUseCase,
    private readonly markEpisodeWatchedUseCase: MarkEpisodeWatchedUseCase,
    private readonly unmarkEpisodeWatchedUseCase: UnmarkEpisodeWatchedUseCase,
    private readonly markSeasonWatchedUseCase: MarkSeasonWatchedUseCase,
    private readonly markUpToEpisodeUseCase: MarkUpToEpisodeUseCase,
    private readonly listLibraryUseCase: ListLibraryUseCase,
    // Sole auxiliary use of the repository directly from the controller: a
    // tracked item's own record never carries the tmdbId a
    // `TrackedItemResponse` requires on the wire (only the create route has
    // it on hand, straight from the request body) — see
    // `PrismaTrackingRepository.findTrackedItemTmdbId`'s doc comment.
    private readonly trackedItemMediaReader: PrismaTrackingRepository,
  ) {}

  @Post('items')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true })
  async createTrackedItem(
    @CurrentUser() userId: string,
    @Body() body: AddTrackedItemDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TrackedItemResponse> {
    const { record, created } = await this.createTrackedItemUseCase.executeDetailed({
      userId,
      tmdbId: body.tmdbId,
      mediaType: body.mediaType,
      status: body.status,
    });
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return trackedItemResponseSchema.parse({
      id: record.id,
      mediaType: body.mediaType,
      tmdbId: body.tmdbId,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    });
  }

  @Patch('items/:trackedItemId/status')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true })
  async updateTrackedItemStatus(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
    @Body() body: UpdateTrackedItemStatusDto,
  ): Promise<TrackedItemResponse> {
    const record = await this.updateTrackedItemStatusUseCase.execute({
      userId,
      trackedItemId: params.trackedItemId,
      status: body.status,
    });
    return this.toTrackedItemResponse(record);
  }

  @Delete('items/:trackedItemId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true })
  async deleteTrackedItem(@CurrentUser() userId: string, @Param() params: TrackedItemIdParamDto): Promise<void> {
    await this.deleteTrackedItemUseCase.execute({ userId, trackedItemId: params.trackedItemId });
  }

  @Get('items/:trackedItemId/progress')
  async getProgress(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
  ): Promise<ProgressResponse> {
    const progress = await this.getProgressUseCase.execute({ userId, trackedItemId: params.trackedItemId });
    return progressResponseSchema.parse(progress);
  }

  @Get('items/:trackedItemId/next-episode')
  async getNextEpisode(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
  ): Promise<NextEpisodeResponse> {
    const episode = await this.getNextEpisodeUseCase.execute({ userId, trackedItemId: params.trackedItemId });
    return nextEpisodeResponseSchema.parse({
      episode:
        episode === null
          ? null
          : {
              episodeId: episode.id,
              seasonNumber: episode.seasonNumber,
              episodeNumber: episode.episodeNumber,
              title: episode.title ?? null,
              airDate: toDateOnlyString(episode.airDate),
            },
    });
  }

  @Post('episodes/:episodeId/watched')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true })
  async markEpisodeWatched(
    @CurrentUser() userId: string,
    @Param() params: EpisodeIdParamDto,
    @Body() body: MarkEpisodeWatchedBodyDto,
  ): Promise<EpisodeWatchResponse> {
    const watch = await this.markEpisodeWatchedUseCase.execute({
      userId,
      episodeId: params.episodeId,
      ...(body.watchedAt !== undefined ? { watchedAt: new Date(body.watchedAt) } : {}),
    });
    return episodeWatchResponseSchema.parse({
      episodeId: watch.episodeId,
      watchedAt: watch.watchedAt.toISOString(),
    });
  }

  @Delete('episodes/:episodeId/watched')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true })
  async unmarkEpisodeWatched(@CurrentUser() userId: string, @Param() params: EpisodeIdParamDto): Promise<void> {
    await this.unmarkEpisodeWatchedUseCase.execute({ userId, episodeId: params.episodeId });
  }

  @Post('items/:trackedItemId/seasons/:seasonNumber/watched')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true })
  async markSeasonWatched(
    @CurrentUser() userId: string,
    @Param() params: MarkSeasonWatchedParamDto,
  ): Promise<BulkMarkWatchedResponse> {
    const result = await this.markSeasonWatchedUseCase.execute({
      userId,
      trackedItemId: params.trackedItemId,
      seasonNumber: params.seasonNumber,
    });
    return bulkMarkWatchedResponseSchema.parse(result);
  }

  @Post('items/:trackedItemId/episodes/:episodeId/watched-up-to')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({ default: true, 'catalog-search': true, 'catalog-detail': true })
  async markUpToEpisode(
    @CurrentUser() userId: string,
    @Param() params: MarkUpToEpisodeParamDto,
  ): Promise<BulkMarkWatchedResponse> {
    const result = await this.markUpToEpisodeUseCase.execute({
      userId,
      trackedItemId: params.trackedItemId,
      episodeId: params.episodeId,
    });
    return bulkMarkWatchedResponseSchema.parse(result);
  }

  @Get('library')
  async listLibrary(@CurrentUser() userId: string, @Query() query: LibraryQueryDto): Promise<LibraryResponse> {
    const result = await this.listLibraryUseCase.execute({
      userId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
    return libraryResponseSchema.parse({
      page: result.page,
      pageSize: result.pageSize,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
      items: result.items.map((item) => ({
        trackedItemId: item.trackedItemId,
        mediaType: item.mediaType,
        tmdbId: item.tmdbId,
        title: item.title,
        posterPath: item.posterPath,
        status: item.status,
        progress: item.progress,
        updatedAt: item.updatedAt.toISOString(),
      })),
    });
  }

  private async toTrackedItemResponse(record: TrackedItemRecord): Promise<TrackedItemResponse> {
    const tmdbId = await this.trackedItemMediaReader.findTrackedItemTmdbId(record);
    return trackedItemResponseSchema.parse({
      id: record.id,
      mediaType: record.showId !== null ? 'show' : 'movie',
      tmdbId,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    });
  }
}

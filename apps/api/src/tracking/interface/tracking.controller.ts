import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Res, UseFilters, UseGuards } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, ApiResponse, ApiTags, getSchemaPath } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  bulkMarkWatchedResponseSchema,
  episodeWatchResponseSchema,
  libraryResponseSchema,
  nextEpisodeResponseSchema,
  progressResponseSchema,
  showEpisodesViewResponseSchema,
  statsResponseSchema,
  todayActivityResponseSchema,
  trackedItemResponseSchema,
  upcomingEpisodesResponseSchema,
  watchedEpisodesResponseSchema,
  type BulkMarkWatchedResponse,
  type EpisodeWatchResponse,
  type LibraryResponse,
  type NextEpisodeResponse,
  type ProgressResponse,
  type ShowEpisodesViewResponse,
  type StatsResponse,
  type TodayActivityResponse,
  type TrackedItemResponse,
  type UpcomingEpisodesResponse,
  type WatchedEpisodesResponse,
} from '@arcatv/shared';
import type { Response } from 'express';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { CreateTrackedItemUseCase } from '../application/use-cases/create-tracked-item.use-case.js';
import { DeleteTrackedItemUseCase } from '../application/use-cases/delete-tracked-item.use-case.js';
import { GetNextEpisodeUseCase } from '../application/use-cases/get-next-episode.use-case.js';
import { SetSeasonIgnoredUseCase } from '../application/use-cases/set-season-ignored.use-case.js';
import { GetProgressUseCase } from '../application/use-cases/get-progress.use-case.js';
import { GetShowEpisodesViewUseCase } from '../application/use-cases/get-show-episodes-view.use-case.js';
import { GetShowEpisodesViewByTmdbUseCase } from '../application/use-cases/get-show-episodes-view-by-tmdb.use-case.js';
import { GetUpcomingEpisodesUseCase } from '../application/use-cases/get-upcoming-episodes.use-case.js';
import { GetWatchedEpisodesUseCase } from '../application/use-cases/get-watched-episodes.use-case.js';
import { ListLibraryUseCase } from '../application/use-cases/list-library.use-case.js';
import { MarkEpisodeWatchedUseCase } from '../application/use-cases/mark-episode-watched.use-case.js';
import { MarkSeasonWatchedUseCase } from '../application/use-cases/mark-season-watched.use-case.js';
import { UnmarkSeasonWatchedUseCase } from '../application/use-cases/unmark-season-watched.use-case.js';
import { MarkShowWatchedUseCase } from '../application/use-cases/mark-show-watched.use-case.js';
import { UnmarkShowWatchedUseCase } from '../application/use-cases/unmark-show-watched.use-case.js';
import { MarkUpToEpisodeUseCase } from '../application/use-cases/mark-up-to-episode.use-case.js';
import { GetStatsUseCase } from '../application/use-cases/get-stats.use-case.js';
import { GetTodayActivityUseCase } from '../application/use-cases/get-today-activity.use-case.js';
import { UnmarkEpisodeWatchedUseCase } from '../application/use-cases/unmark-episode-watched.use-case.js';
import { UpdateTrackedItemStatusUseCase } from '../application/use-cases/update-tracked-item-status.use-case.js';
import { toDateOnlyString } from './date.util.js';
import { AddTrackedItemDto } from './dto/add-tracked-item.dto.js';
import { BulkMarkWatchedResponseDto } from './dto/bulk-mark-watched-response.dto.js';
import { EpisodeIdParamDto } from './dto/episode-id-param.dto.js';
import { EpisodeWatchResponseDto } from './dto/episode-watch-response.dto.js';
import { LibraryQueryDto } from './dto/library-query.dto.js';
import { LibraryResponseDto } from './dto/library-response.dto.js';
import { MarkEpisodeWatchedBodyDto } from './dto/mark-episode-watched-body.dto.js';
import { MarkSeasonWatchedParamDto } from './dto/mark-season-watched-param.dto.js';
import { MarkUpToEpisodeParamDto } from './dto/mark-up-to-episode-param.dto.js';
import { NextEpisodeResponseDto } from './dto/next-episode-response.dto.js';
import { MovieProgressResponseDto, ShowProgressResponseDto } from './dto/progress-response.dto.js';
import { TrackedItemIdParamDto } from './dto/tracked-item-id-param.dto.js';
import { ShowEpisodesViewResponseDto } from './dto/show-episodes-view-response.dto.js';
import { ShowTmdbIdParamDto } from './dto/show-tmdb-id-param.dto.js';
import { StatsResponseDto } from './dto/stats-response.dto.js';
import { TodayActivityQueryDto } from './dto/today-activity-query.dto.js';
import { TodayActivityResponseDto } from './dto/today-activity-response.dto.js';
import { UpcomingEpisodesResponseDto } from './dto/upcoming-episodes-response.dto.js';
import { UpcomingQueryDto } from './dto/upcoming-query.dto.js';
import { TrackedItemResponseDto } from './dto/tracked-item-response.dto.js';
import { TrackingProblemDetailsDto } from './dto/tracking-problem-details.dto.js';
import { UpdateTrackedItemStatusDto } from './dto/update-tracked-item-status.dto.js';
import { WatchedEpisodesResponseDto } from './dto/watched-episodes-response.dto.js';
import { TrackingErrorFilter } from './tracking-error.filter.js';

/**
 * Thin HTTP boundary over the tracking use-cases (mirrors CatalogController/
 * AccountController): validation is delegated to Zod DTOs (`dto/`) run by the
 * global `ZodValidationPipe`, error translation to `TrackingErrorFilter`
 * (`@UseFilters`). NOT `@Public()` — every route below requires the global
 * `JwtAuthGuard`'s bearer token, and `userId` is read exclusively from
 * `@CurrentUser()` (the JWT `sub` claim), never the body/query/path — see
 * apps/api/test/tracking-isolation.e2e-spec.ts.
 *
 * review M1 (layering): this controller depends ONLY on use-cases, never on
 * `PrismaTrackingRepository` (an infrastructure class) directly — same rule
 * `CatalogController` already follows. The `updateTrackedItemStatus` route
 * used to be the sole exception (it injected `PrismaTrackingRepository`
 * itself to resolve the response's `tmdbId`); that resolution now lives
 * behind `UpdateTrackedItemStatusUseCase.executeDetailed()`.
 */
@ApiTags('tracking')
@Controller('tracking')
@UseFilters(TrackingErrorFilter)
export class TrackingController {
  constructor(
    private readonly createTrackedItemUseCase: CreateTrackedItemUseCase,
    private readonly updateTrackedItemStatusUseCase: UpdateTrackedItemStatusUseCase,
    private readonly deleteTrackedItemUseCase: DeleteTrackedItemUseCase,
    private readonly setSeasonIgnored: SetSeasonIgnoredUseCase,
    private readonly getProgressUseCase: GetProgressUseCase,
    private readonly getNextEpisodeUseCase: GetNextEpisodeUseCase,
    private readonly getWatchedEpisodesUseCase: GetWatchedEpisodesUseCase,
    private readonly getShowEpisodesViewUseCase: GetShowEpisodesViewUseCase,
    private readonly getShowEpisodesViewByTmdbUseCase: GetShowEpisodesViewByTmdbUseCase,
    private readonly markEpisodeWatchedUseCase: MarkEpisodeWatchedUseCase,
    private readonly unmarkEpisodeWatchedUseCase: UnmarkEpisodeWatchedUseCase,
    private readonly markSeasonWatchedUseCase: MarkSeasonWatchedUseCase,
    private readonly unmarkSeasonWatchedUseCase: UnmarkSeasonWatchedUseCase,
    private readonly markShowWatchedUseCase: MarkShowWatchedUseCase,
    private readonly unmarkShowWatchedUseCase: UnmarkShowWatchedUseCase,
    private readonly markUpToEpisodeUseCase: MarkUpToEpisodeUseCase,
    private readonly listLibraryUseCase: ListLibraryUseCase,
    private readonly getStatsUseCase: GetStatsUseCase,
    private readonly getTodayActivityUseCase: GetTodayActivityUseCase,
    private readonly getUpcomingEpisodesUseCase: GetUpcomingEpisodesUseCase,
  ) {}

  @Post('items')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiResponse({ status: 201, type: TrackedItemResponseDto, description: 'A new tracked item was created.' })
  @ApiResponse({
    status: 200,
    type: TrackedItemResponseDto,
    description: 'The (tmdbId, mediaType) pair was already tracked by this user — idempotent re-add, no duplicate.',
  })
  @ApiResponse({
    status: 400,
    type: TrackingProblemDetailsDto,
    description: 'Invalid tmdbId/mediaType/status (validated before any catalog sync).',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: 'No such show/movie on TMDB (code MEDIA_NOT_FOUND).',
  })
  @ApiResponse({
    status: 503,
    type: TrackingProblemDetailsDto,
    description: 'TMDB is unreachable (code TMDB_UNAVAILABLE).',
  })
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
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ type: TrackedItemResponseDto, description: 'The tracked item now has the requested status.' })
  @ApiResponse({
    status: 400,
    type: TrackingProblemDetailsDto,
    description: 'Unknown status literal.',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
  async updateTrackedItemStatus(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
    @Body() body: UpdateTrackedItemStatusDto,
  ): Promise<TrackedItemResponse> {
    const { record, tmdbId } = await this.updateTrackedItemStatusUseCase.executeDetailed({
      userId,
      trackedItemId: params.trackedItemId,
      status: body.status,
    });
    return trackedItemResponseSchema.parse({
      id: record.id,
      mediaType: record.showId !== null ? 'show' : 'movie',
      tmdbId,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    });
  }

  @Delete('items/:trackedItemId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiResponse({ status: 204, description: 'The tracked item was deleted. Episode watch history is never erased.' })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
  async deleteTrackedItem(@CurrentUser() userId: string, @Param() params: TrackedItemIdParamDto): Promise<void> {
    await this.deleteTrackedItemUseCase.execute({ userId, trackedItemId: params.trackedItemId });
  }

  @Get('items/:trackedItemId/progress')
  @ApiExtraModels(ShowProgressResponseDto, MovieProgressResponseDto)
  @ApiOkResponse({
    description: 'Episode progress for a show, or status alone for a movie.',
    schema: { oneOf: [{ $ref: getSchemaPath(ShowProgressResponseDto) }, { $ref: getSchemaPath(MovieProgressResponseDto) }] },
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
  async getProgress(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
  ): Promise<ProgressResponse> {
    const progress = await this.getProgressUseCase.execute({ userId, trackedItemId: params.trackedItemId });
    return progressResponseSchema.parse(progress);
  }

  @Get('items/:trackedItemId/next-episode')
  @ApiOkResponse({
    type: NextEpisodeResponseDto,
    description: 'The next unwatched episode, or `episode: null` when fully caught up (never a 404).',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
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

  @Get('items/:trackedItemId/watched-episodes')
  @ApiOkResponse({
    type: WatchedEpisodesResponseDto,
    description: 'Every watched episode id for this tracked show (empty array for a movie, never a 404).',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
  async getWatchedEpisodes(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
  ): Promise<WatchedEpisodesResponse> {
    const episodeIds = await this.getWatchedEpisodesUseCase.execute({
      userId,
      trackedItemId: params.trackedItemId,
    });
    return watchedEpisodesResponseSchema.parse({ episodeIds });
  }

  @Get('items/:trackedItemId/episodes')
  @ApiOkResponse({
    type: ShowEpisodesViewResponseDto,
    description:
      'Every season and episode for this tracked show, pre-merged with watch status (empty array for a movie, never a 404).',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
  async getShowEpisodesView(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
  ): Promise<ShowEpisodesViewResponse> {
    const view = await this.getShowEpisodesViewUseCase.execute({
      userId,
      trackedItemId: params.trackedItemId,
    });
    return showEpisodesViewResponseSchema.parse({
      seasons: view.seasons.map((season) => ({
        ...season,
        episodes: season.episodes.map((episode) => ({
          ...episode,
          airDate: toDateOnlyString(episode.airDate),
        })),
      })),
    });
  }

  @Get('shows/:tmdbId/episodes')
  @ApiOkResponse({
    type: ShowEpisodesViewResponseDto,
    description:
      "Every season and episode of a show (by TMDB id), pre-merged with the caller's watch status — available whether or not the show is tracked.",
  })
  async getShowEpisodesByTmdb(
    @CurrentUser() userId: string,
    @Param() params: ShowTmdbIdParamDto,
  ): Promise<ShowEpisodesViewResponse> {
    const view = await this.getShowEpisodesViewByTmdbUseCase.execute({ userId, tmdbId: params.tmdbId });
    return showEpisodesViewResponseSchema.parse({
      seasons: view.seasons.map((season) => ({
        ...season,
        episodes: season.episodes.map((episode) => ({
          ...episode,
          airDate: toDateOnlyString(episode.airDate),
        })),
      })),
    });
  }

  @Post('episodes/:episodeId/watched')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({
    type: EpisodeWatchResponseDto,
    description: 'The episode is marked watched (idempotent — re-marking updates watchedAt in place).',
  })
  @ApiResponse({
    status: 400,
    type: TrackingProblemDetailsDto,
    description: 'watchedAt is not a valid ISO-8601 datetime, or falls outside the allowed bounds.',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: 'No such episode (code EPISODE_NOT_FOUND).',
  })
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
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiResponse({
    status: 204,
    description: 'The episode is unmarked (idempotent — unmarking an already-unwatched episode is a no-op).',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: 'No such episode (code EPISODE_NOT_FOUND).',
  })
  async unmarkEpisodeWatched(@CurrentUser() userId: string, @Param() params: EpisodeIdParamDto): Promise<void> {
    await this.unmarkEpisodeWatchedUseCase.execute({ userId, episodeId: params.episodeId });
  }

  @Post('items/:trackedItemId/seasons/:seasonNumber/ignored')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiResponse({ status: 204, description: 'Season preference saved without changing watch history.' })
  async ignoreSeason(@CurrentUser() userId: string, @Param() params: MarkSeasonWatchedParamDto): Promise<void> {
    await this.setSeasonIgnored.execute(userId, params.trackedItemId, params.seasonNumber, true);
  }

  @Delete('items/:trackedItemId/seasons/:seasonNumber/ignored')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiResponse({ status: 204, description: 'Season preference saved without changing watch history.' })
  async restoreSeason(@CurrentUser() userId: string, @Param() params: MarkSeasonWatchedParamDto): Promise<void> {
    await this.setSeasonIgnored.execute(userId, params.trackedItemId, params.seasonNumber, false);
  }

  @Post('items/:trackedItemId/seasons/:seasonNumber/watched')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({
    type: BulkMarkWatchedResponseDto,
    description: 'Count of previously-unwatched episodes newly marked (0 for a movie or an already-watched season).',
  })
  @ApiResponse({
    status: 400,
    type: TrackingProblemDetailsDto,
    description: 'Non-integer or negative :seasonNumber.',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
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

  @Delete('items/:trackedItemId/seasons/:seasonNumber/watched')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({
    type: BulkMarkWatchedResponseDto,
    description: 'Count of previously-watched episodes of the season whose watch mark was removed (0 for a movie).',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
  async unmarkSeasonWatched(
    @CurrentUser() userId: string,
    @Param() params: MarkSeasonWatchedParamDto,
  ): Promise<BulkMarkWatchedResponse> {
    const result = await this.unmarkSeasonWatchedUseCase.execute({
      userId,
      trackedItemId: params.trackedItemId,
      seasonNumber: params.seasonNumber,
    });
    return bulkMarkWatchedResponseSchema.parse(result);
  }

  @Post('items/:trackedItemId/watched')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({
    type: BulkMarkWatchedResponseDto,
    description: 'Count of previously-unwatched episodes newly marked across the whole show (0 for a movie).',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
  async markShowWatched(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
  ): Promise<BulkMarkWatchedResponse> {
    const result = await this.markShowWatchedUseCase.execute({
      userId,
      trackedItemId: params.trackedItemId,
    });
    return bulkMarkWatchedResponseSchema.parse(result);
  }

  @Delete('items/:trackedItemId/watched')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({
    type: BulkMarkWatchedResponseDto,
    description: 'Count of previously-watched episodes across the whole show whose watch mark was removed (0 for a movie).',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description: "No such tracked item, or it doesn't belong to the caller (code TRACKED_ITEM_NOT_FOUND).",
  })
  async unmarkShowWatched(
    @CurrentUser() userId: string,
    @Param() params: TrackedItemIdParamDto,
  ): Promise<BulkMarkWatchedResponse> {
    const result = await this.unmarkShowWatchedUseCase.execute({
      userId,
      trackedItemId: params.trackedItemId,
    });
    return bulkMarkWatchedResponseSchema.parse(result);
  }

  @Post('items/:trackedItemId/episodes/:episodeId/watched-up-to')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'tracking-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'catalog-detail': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({
    type: BulkMarkWatchedResponseDto,
    description: 'Count of previously-unwatched episodes newly marked, up to and including the target episode.',
  })
  @ApiResponse({
    status: 404,
    type: TrackingProblemDetailsDto,
    description:
      "No such tracked item (code TRACKED_ITEM_NOT_FOUND), or :episodeId doesn't belong to that show's episodes (code EPISODE_NOT_FOUND).",
  })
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
  @ApiOkResponse({ type: LibraryResponseDto, description: "The caller's tracked items, filtered/paginated." })
  @ApiResponse({
    status: 400,
    type: TrackingProblemDetailsDto,
    description: 'Invalid status/page/pageSize.',
  })
  async listLibrary(@CurrentUser() userId: string, @Query() query: LibraryQueryDto): Promise<LibraryResponse> {
    const result = await this.listLibraryUseCase.execute({
      userId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.search !== undefined ? { search: query.search } : {}),
      ...(query.mediaType !== undefined ? { mediaType: query.mediaType } : {}),
      ...(query.ratingMin !== undefined ? { ratingMin: query.ratingMin } : {}),
      sort: query.sort,
      order: query.order,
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
        effectiveStatus: item.effectiveStatus,
        progress: item.progress,
        rating: item.rating,
        updatedAt: item.updatedAt.toISOString(),
      })),
    });
  }

  @Get('stats')
  @ApiOkResponse({
    type: StatsResponseDto,
    description: "The caller's personal viewing statistics (counts + runtime totals).",
  })
  async getStats(@CurrentUser() userId: string): Promise<StatsResponse> {
    const stats = await this.getStatsUseCase.execute({ userId });
    return statsResponseSchema.parse(stats);
  }

  @Get('today-activity')
  @ApiOkResponse({
    type: TodayActivityResponseDto,
    description: "The caller's episode-watch count and summed runtime since the given instant (daily challenges).",
  })
  @ApiResponse({
    status: 400,
    type: TrackingProblemDetailsDto,
    description: 'Invalid or missing `since` (must be an ISO 8601 date-time).',
  })
  async getTodayActivity(
    @CurrentUser() userId: string,
    @Query() query: TodayActivityQueryDto,
  ): Promise<TodayActivityResponse> {
    const activity = await this.getTodayActivityUseCase.execute({ userId, since: new Date(query.since) });
    return todayActivityResponseSchema.parse(activity);
  }

  @Get('upcoming')
  @ApiOkResponse({
    type: UpcomingEpisodesResponseDto,
    description:
      "The caller's upcoming (today-or-later) episodes across every tracked, non-dropped show, soonest first.",
  })
  @ApiResponse({
    status: 400,
    type: TrackingProblemDetailsDto,
    description: 'Invalid limit (non-integer, non-positive, or above the maximum).',
  })
  async getUpcoming(
    @CurrentUser() userId: string,
    @Query() query: UpcomingQueryDto,
  ): Promise<UpcomingEpisodesResponse> {
    const episodes = await this.getUpcomingEpisodesUseCase.execute({ userId, limit: query.limit });
    return upcomingEpisodesResponseSchema.parse({
      episodes: episodes.map((episode) => ({
        showTmdbId: episode.showTmdbId,
        showTitle: episode.showTitle,
        posterPath: episode.posterPath,
        episodeId: episode.episodeId,
        seasonNumber: episode.seasonNumber,
        episodeNumber: episode.episodeNumber,
        title: episode.title,
        airDate: toDateOnlyString(episode.airDate),
      })),
    });
  }
}

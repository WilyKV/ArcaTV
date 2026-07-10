import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, Res, UseFilters, UseGuards } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  listRatingsResponseSchema,
  ratingResponseSchema,
  type ListRatingsResponse,
  type RatingResponse,
  type RatingTarget,
  type RatingTargetType,
} from '@bingelog/shared';
import type { Response } from 'express';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { ratingTargetTypeOf, type RatingRecord } from '../application/rating-record.js';
import { DeleteRatingUseCase } from '../application/use-cases/delete-rating.use-case.js';
import { GetRatingUseCase } from '../application/use-cases/get-rating.use-case.js';
import { GetRatingByTargetUseCase, type RatingByTargetInput } from '../application/use-cases/get-rating-by-target.use-case.js';
import { ListRatingsUseCase, type RatingRow } from '../application/use-cases/list-ratings.use-case.js';
import { UpsertRatingUseCase, type UpsertRatingInput } from '../application/use-cases/upsert-rating.use-case.js';
import { ListRatingsQueryDto } from './dto/list-ratings-query.dto.js';
import { RatingByTargetQueryDto } from './dto/rating-by-target-query.dto.js';
import { RatingIdParamDto } from './dto/rating-id-param.dto.js';
import { RatingResponseDto } from './dto/rating-response.dto.js';
import { ListRatingsResponseDto } from './dto/list-ratings-response.dto.js';
import { RatingsProblemDetailsDto } from './dto/ratings-problem-details.dto.js';
import { UpsertRatingDto } from './dto/upsert-rating.dto.js';
import { RatingsErrorFilter } from './ratings-error.filter.js';

interface TargetFields {
  targetType: RatingTargetType;
  tmdbId?: number;
  showTmdbId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
}

/**
 * Asserts a target-identity field the repository is expected to always
 * populate (via a Prisma `include`) is actually present — an invariant
 * guard, not a legitimate "missing data" outcome (mirrors
 * `TrackedItemInvariantViolationError`'s rationale in the tracking module).
 */
function requireNumber(value: number | undefined, fieldName: string): number {
  if (value === undefined) {
    throw new Error(`Rating is missing its required target field: ${fieldName}.`);
  }
  return value;
}

/** Builds the wire-level `target` from any target-identity-shaped source — the request body/query (fields already known from caller input) or a persisted record/row (fields populated by the repository via a join). */
function buildTarget(fields: TargetFields): RatingTarget {
  switch (fields.targetType) {
    case 'show':
      return { targetType: 'show', tmdbId: requireNumber(fields.tmdbId, 'tmdbId') };
    case 'movie':
      return { targetType: 'movie', tmdbId: requireNumber(fields.tmdbId, 'tmdbId') };
    case 'season':
      return {
        targetType: 'season',
        showTmdbId: requireNumber(fields.showTmdbId, 'showTmdbId'),
        seasonNumber: requireNumber(fields.seasonNumber, 'seasonNumber'),
      };
    case 'episode':
      return {
        targetType: 'episode',
        showTmdbId: requireNumber(fields.showTmdbId, 'showTmdbId'),
        seasonNumber: requireNumber(fields.seasonNumber, 'seasonNumber'),
        episodeNumber: requireNumber(fields.episodeNumber, 'episodeNumber'),
      };
  }
}

function targetFromRecord(record: RatingRecord): RatingTarget {
  return buildTarget({
    targetType: ratingTargetTypeOf(record),
    ...(record.tmdbId !== undefined ? { tmdbId: record.tmdbId } : {}),
    ...(record.showTmdbId !== undefined ? { showTmdbId: record.showTmdbId } : {}),
    ...(record.seasonNumber !== undefined ? { seasonNumber: record.seasonNumber } : {}),
    ...(record.episodeNumber !== undefined ? { episodeNumber: record.episodeNumber } : {}),
  });
}

function toRatingResponse(record: RatingRecord, target: RatingTarget): RatingResponse {
  return ratingResponseSchema.parse({
    id: record.id,
    target,
    score: record.score,
    comment: record.comment,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

function toUpsertInput(userId: string, body: UpsertRatingDto): UpsertRatingInput {
  const comment = body.comment !== undefined ? { comment: body.comment } : {};
  switch (body.targetType) {
    case 'show':
      return { userId, targetType: 'show', tmdbId: body.tmdbId, score: body.score, ...comment };
    case 'movie':
      return { userId, targetType: 'movie', tmdbId: body.tmdbId, score: body.score, ...comment };
    case 'season':
      return {
        userId,
        targetType: 'season',
        showTmdbId: body.showTmdbId,
        seasonNumber: body.seasonNumber,
        score: body.score,
        ...comment,
      };
    case 'episode':
      return {
        userId,
        targetType: 'episode',
        showTmdbId: body.showTmdbId,
        seasonNumber: body.seasonNumber,
        episodeNumber: body.episodeNumber,
        score: body.score,
        ...comment,
      };
  }
}

function toByTargetInput(userId: string, query: RatingByTargetQueryDto): RatingByTargetInput {
  switch (query.targetType) {
    case 'show':
      return { userId, targetType: 'show', tmdbId: query.tmdbId };
    case 'movie':
      return { userId, targetType: 'movie', tmdbId: query.tmdbId };
    case 'season':
      return { userId, targetType: 'season', showTmdbId: query.showTmdbId, seasonNumber: query.seasonNumber };
    case 'episode':
      return {
        userId,
        targetType: 'episode',
        showTmdbId: query.showTmdbId,
        seasonNumber: query.seasonNumber,
        episodeNumber: query.episodeNumber,
      };
  }
}

function toRatingRowResponse(row: RatingRow): RatingResponse {
  return ratingResponseSchema.parse({
    id: row.id,
    target: buildTarget(row),
    score: row.score,
    comment: row.comment,
    createdAt: (row.createdAt ?? row.updatedAt).toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

const MUTATION_SKIP_THROTTLE = {
  default: true,
  'catalog-search': true,
  'catalog-detail': true,
  'tracking-mutation': true,
  'favorites-mutation': true,
  'lists-mutation': true,
  'import-mutation': true,
} as const;

/**
 * Thin HTTP boundary over the ratings use-cases (mirrors TrackingController/
 * FavoritesController): validation is delegated to Zod DTOs (`dto/`) run by
 * the global `ZodValidationPipe`, error translation to `RatingsErrorFilter`
 * (`@UseFilters`). NOT `@Public()` — every route below requires the global
 * `JwtAuthGuard`'s bearer token, and `userId` is read exclusively from
 * `@CurrentUser()` (the JWT `sub` claim), never the body/query/path — see
 * apps/api/test/ratings-isolation.e2e-spec.ts.
 */
@ApiTags('ratings')
@Controller('ratings')
@UseFilters(RatingsErrorFilter)
export class RatingsController {
  constructor(
    private readonly upsertRatingUseCase: UpsertRatingUseCase,
    private readonly deleteRatingUseCase: DeleteRatingUseCase,
    private readonly getRatingUseCase: GetRatingUseCase,
    private readonly getRatingByTargetUseCase: GetRatingByTargetUseCase,
    private readonly listRatingsUseCase: ListRatingsUseCase,
  ) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'ratings-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle(MUTATION_SKIP_THROTTLE)
  @ApiResponse({ status: 201, type: RatingResponseDto, description: 'A new rating was created.' })
  @ApiResponse({
    status: 200,
    type: RatingResponseDto,
    description: 'The caller already had a rating for that target — updated in place (UPSERT), no duplicate.',
  })
  @ApiResponse({ status: 400, type: RatingsProblemDetailsDto, description: 'Invalid target/score/comment.' })
  @ApiResponse({
    status: 404,
    type: RatingsProblemDetailsDto,
    description: 'No such show/movie on TMDB (RATING_MEDIA_NOT_FOUND), or that season/episode number (RATING_TARGET_NOT_FOUND).',
  })
  @ApiResponse({ status: 503, type: RatingsProblemDetailsDto, description: 'TMDB is unreachable (RATING_PROVIDER_UNAVAILABLE).' })
  async upsertRating(
    @CurrentUser() userId: string,
    @Body() body: UpsertRatingDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RatingResponse> {
    const { record, created } = await this.upsertRatingUseCase.executeDetailed(toUpsertInput(userId, body));
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return toRatingResponse(record, buildTarget(body));
  }

  @Get('by-target')
  @ApiResponse({ status: 200, type: RatingResponseDto, description: "The caller's rating for that target." })
  @ApiResponse({
    status: 404,
    type: RatingsProblemDetailsDto,
    description: 'No rating for that target yet, or the target itself is not cached (RATING_NOT_FOUND).',
  })
  async getRatingByTarget(
    @CurrentUser() userId: string,
    @Query() query: RatingByTargetQueryDto,
  ): Promise<RatingResponse> {
    const record = await this.getRatingByTargetUseCase.execute(toByTargetInput(userId, query));
    return toRatingResponse(record, buildTarget(query));
  }

  @Get(':ratingId')
  @ApiResponse({ status: 200, type: RatingResponseDto, description: 'The rating.' })
  @ApiResponse({
    status: 404,
    type: RatingsProblemDetailsDto,
    description: "No such rating, or it doesn't belong to the caller (RATING_NOT_FOUND).",
  })
  async getRating(@CurrentUser() userId: string, @Param() params: RatingIdParamDto): Promise<RatingResponse> {
    const record = await this.getRatingUseCase.execute({ userId, ratingId: params.ratingId });
    return toRatingResponse(record, targetFromRecord(record));
  }

  @Get()
  @ApiResponse({ status: 200, type: ListRatingsResponseDto, description: "The caller's ratings, paginated." })
  async listRatings(@CurrentUser() userId: string, @Query() query: ListRatingsQueryDto): Promise<ListRatingsResponse> {
    const result = await this.listRatingsUseCase.execute({
      userId,
      ...(query.targetType !== undefined ? { targetType: query.targetType } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
    return listRatingsResponseSchema.parse({
      page: result.page,
      pageSize: result.pageSize,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
      items: result.items.map((item) => toRatingRowResponse(item)),
    });
  }

  @Delete(':ratingId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'ratings-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle(MUTATION_SKIP_THROTTLE)
  @ApiResponse({ status: 204, description: 'The rating was deleted.' })
  @ApiResponse({
    status: 404,
    type: RatingsProblemDetailsDto,
    description: "No such rating, or it doesn't belong to the caller (RATING_NOT_FOUND).",
  })
  async deleteRating(@CurrentUser() userId: string, @Param() params: RatingIdParamDto): Promise<void> {
    await this.deleteRatingUseCase.execute({ userId, ratingId: params.ratingId });
  }
}

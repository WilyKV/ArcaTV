import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, Res, UseFilters, UseGuards } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { commentCountResponseSchema, commentResponseSchema, type CommentCountResponse, type CommentResponse } from '@arcatv/shared';
import type { Response } from 'express';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import type { CommentRecord } from '../application/comment-record.js';
import { CountCommentsUseCase } from '../application/use-cases/count-comments.use-case.js';
import { DeleteCommentUseCase } from '../application/use-cases/delete-comment.use-case.js';
import { GetCommentByTargetUseCase } from '../application/use-cases/get-comment-by-target.use-case.js';
import { UpsertCommentUseCase } from '../application/use-cases/upsert-comment.use-case.js';
import { CloudGuard } from './cloud.guard.js';
import { CommentByTargetQueryDto } from './dto/comment-by-target-query.dto.js';
import { CommentIdParamDto } from './dto/comment-id-param.dto.js';
import { CommentResponseDto } from './dto/comment-response.dto.js';
import { CommentsProblemDetailsDto } from './dto/comments-problem-details.dto.js';
import { UpsertCommentDto } from './dto/upsert-comment.dto.js';
import { CommentsErrorFilter } from './comments-error.filter.js';

function toCommentResponse(record: CommentRecord): CommentResponse {
  return commentResponseSchema.parse({
    id: record.id,
    mediaType: record.mediaType,
    tmdbId: record.tmdbId,
    body: record.body,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

/**
 * Comments reuse the shared `ratings-mutation` throttler bucket rather than
 * introducing their own named bucket — both are low-frequency, per-user
 * mutations, and adding a bucket to `THROTTLER_CONFIG` would force an
 * exhaustive `@SkipThrottle` update across every other module's mutation
 * routes (the self-enforcing skip-throttle completeness specs). This skip set
 * therefore covers every OTHER named throttler, so a comment mutation is
 * metered against `ratings-mutation` only.
 */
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
 * Thin HTTP boundary over the comments use-cases. NOT `@Public()` — every
 * route requires the global `JwtAuthGuard`, and is additionally gated by
 * `CloudGuard` (cloud/subscription tier only). `userId` is read exclusively
 * from `@CurrentUser()` (JWT `sub`), never the body/query/path (ADR-0009).
 */
@ApiTags('comments')
@Controller('comments')
@UseGuards(CloudGuard)
@UseFilters(CommentsErrorFilter)
export class CommentsController {
  constructor(
    private readonly upsertCommentUseCase: UpsertCommentUseCase,
    private readonly getCommentByTargetUseCase: GetCommentByTargetUseCase,
    private readonly deleteCommentUseCase: DeleteCommentUseCase,
    private readonly countCommentsUseCase: CountCommentsUseCase,
  ) {}

  @Get('count')
  @ApiResponse({ status: 200, description: 'How many comments the caller has written.' })
  async count(@CurrentUser() userId: string): Promise<CommentCountResponse> {
    const count = await this.countCommentsUseCase.execute(userId);
    return commentCountResponseSchema.parse({ count });
  }

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'ratings-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle(MUTATION_SKIP_THROTTLE)
  @ApiResponse({ status: 201, type: CommentResponseDto, description: 'A new comment was created.' })
  @ApiResponse({
    status: 200,
    type: CommentResponseDto,
    description: 'The caller already had a comment for that title — updated in place (UPSERT), no duplicate.',
  })
  @ApiResponse({ status: 400, type: CommentsProblemDetailsDto, description: 'Invalid media type / tmdbId / body.' })
  @ApiResponse({ status: 403, type: CommentsProblemDetailsDto, description: 'The account is not on the cloud tier.' })
  async upsertComment(
    @CurrentUser() userId: string,
    @Body() body: UpsertCommentDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CommentResponse> {
    const { record, created } = await this.upsertCommentUseCase.executeDetailed({
      userId,
      mediaType: body.mediaType,
      tmdbId: body.tmdbId,
      body: body.body,
    });
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return toCommentResponse(record);
  }

  @Get('by-target')
  @ApiResponse({ status: 200, type: CommentResponseDto, description: "The caller's comment for that title." })
  @ApiResponse({ status: 403, type: CommentsProblemDetailsDto, description: 'The account is not on the cloud tier.' })
  @ApiResponse({
    status: 404,
    type: CommentsProblemDetailsDto,
    description: 'No comment for that title yet (COMMENT_NOT_FOUND).',
  })
  async getCommentByTarget(
    @CurrentUser() userId: string,
    @Query() query: CommentByTargetQueryDto,
  ): Promise<CommentResponse> {
    const record = await this.getCommentByTargetUseCase.execute({
      userId,
      mediaType: query.mediaType,
      tmdbId: query.tmdbId,
    });
    return toCommentResponse(record);
  }

  @Delete(':commentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'ratings-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle(MUTATION_SKIP_THROTTLE)
  @ApiResponse({ status: 204, description: 'The comment was deleted.' })
  @ApiResponse({ status: 403, type: CommentsProblemDetailsDto, description: 'The account is not on the cloud tier.' })
  @ApiResponse({
    status: 404,
    type: CommentsProblemDetailsDto,
    description: "No such comment, or it doesn't belong to the caller (COMMENT_NOT_FOUND).",
  })
  async deleteComment(@CurrentUser() userId: string, @Param() params: CommentIdParamDto): Promise<void> {
    await this.deleteCommentUseCase.execute({ userId, commentId: params.commentId });
  }
}

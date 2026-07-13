import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseFilters, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { profileResponseSchema, type ProfileResponse } from '@arcatv/shared';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { GetProfileUseCase } from '../application/use-cases/get-profile.use-case.js';
import { UpdateProfileUseCase } from '../application/use-cases/update-profile.use-case.js';
import { FollowUserUseCase } from '../application/use-cases/follow-user.use-case.js';
import { UnfollowUserUseCase } from '../application/use-cases/unfollow-user.use-case.js';
import { ProfileResponseDto } from './dto/profile-response.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UserIdParamDto } from './dto/user-id-param.dto.js';
import { ProfileErrorFilter } from './profile-error.filter.js';

/**
 * HTTP boundary for the `profile` module (mirrors TrackingController): thin,
 * validation delegated to Zod DTOs, error translation to
 * `ProfileErrorFilter`. NOT `@Public()` — every route requires the global
 * `JwtAuthGuard`'s bearer token, and the caller's userId is read exclusively
 * from `@CurrentUser()`, never the body/query/path (the `:userId` path param
 * is only ever the TARGET of a follow, never a data-access scope).
 */
@ApiTags('profile')
@Controller('profile')
@UseFilters(ProfileErrorFilter)
export class ProfileController {
  constructor(
    private readonly getProfileUseCase: GetProfileUseCase,
    private readonly updateProfileUseCase: UpdateProfileUseCase,
    private readonly followUserUseCase: FollowUserUseCase,
    private readonly unfollowUserUseCase: UnfollowUserUseCase,
  ) {}

  @Get('me')
  @ApiOkResponse({ type: ProfileResponseDto, description: "The caller's profile header and social counts." })
  async getMe(@CurrentUser() userId: string): Promise<ProfileResponse> {
    const profile = await this.getProfileUseCase.execute({ userId });
    return profileResponseSchema.parse(profile);
  }

  @Patch('me')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @SkipThrottle({ 'catalog-search': true, 'catalog-detail': true })
  @ApiOkResponse({ type: ProfileResponseDto, description: 'The updated profile.' })
  @ApiResponse({ status: 400, description: 'Invalid display name or banner reference.' })
  async updateMe(@CurrentUser() userId: string, @Body() body: UpdateProfileDto): Promise<ProfileResponse> {
    const profile = await this.updateProfileUseCase.execute({
      userId,
      ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
      ...(body.banner !== undefined ? { banner: body.banner } : {}),
    });
    return profileResponseSchema.parse(profile);
  }

  @Post('follows/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @SkipThrottle({ 'catalog-search': true, 'catalog-detail': true })
  @ApiResponse({ status: 204, description: 'The caller now follows the target (idempotent).' })
  @ApiResponse({ status: 404, description: 'No such target user.' })
  @ApiResponse({ status: 422, description: 'A user cannot follow themselves.' })
  async follow(@CurrentUser() followerId: string, @Param() params: UserIdParamDto): Promise<void> {
    await this.followUserUseCase.execute({ followerId, targetUserId: params.userId });
  }

  @Delete('follows/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @SkipThrottle({ 'catalog-search': true, 'catalog-detail': true })
  @ApiResponse({ status: 204, description: 'The caller no longer follows the target (idempotent).' })
  async unfollow(@CurrentUser() followerId: string, @Param() params: UserIdParamDto): Promise<void> {
    await this.unfollowUserUseCase.execute({ followerId, targetUserId: params.userId });
  }
}

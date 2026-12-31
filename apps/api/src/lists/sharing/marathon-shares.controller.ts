import { BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { listIdParamSchema, marathonShareIdSchema, publishMarathonShareSchema, type MarathonShareStatus, type SharedMarathon } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { Public } from '../../common/auth/public.decorator.js';
import { MarathonSharesService } from './marathon-shares.service.js';

class SharedSourceParam extends createZodDto(listIdParamSchema) {}
class ShareIdParam extends createZodDto(z.object({ shareId: marathonShareIdSchema }).strict()) {}

@Controller('lists/:listId/share')
@UseGuards(ThrottlerGuard)
@SkipThrottle({ 'catalog-search': true, 'catalog-detail': true, 'tracking-mutation': true, 'favorites-mutation': true, 'ratings-mutation': true, 'lists-mutation': true, 'import-mutation': true })
export class MarathonShareManagementController {
  constructor(private readonly shares: MarathonSharesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  status(@CurrentUser() userId: string, @Param() { listId }: SharedSourceParam,
    @Query('images') images?: string, @Query('progress') progress?: string): Promise<MarathonShareStatus> {
    return this.shares.status(userId, listId, { images: images === 'true', progress: progress === 'true' });
  }

  @Put()
  @Header('Cache-Control', 'no-store')
  async publish(@CurrentUser() userId: string, @Param() { listId }: SharedSourceParam, @Body() input: unknown,
    @Query('images') images?: string, @Query('progress') progress?: string): Promise<MarathonShareStatus> {
    const parsed = publishMarathonShareSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Invalid marathon share.');
    const result = await this.shares.publish(userId, listId, parsed.data);
    return {
      shareId: result.shareId,
      ...(images === 'true' ? { includesCover: result.includesCover } : {}),
      ...(progress === 'true' ? { includesProgress: result.includesProgress } : {}),
    };
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(@CurrentUser() userId: string, @Param() { listId }: SharedSourceParam): Promise<void> {
    return this.shares.revoke(userId, listId);
  }
}

@Controller('marathon-shares')
@UseGuards(ThrottlerGuard)
@SkipThrottle({ 'catalog-search': true, 'catalog-detail': true, 'tracking-mutation': true, 'favorites-mutation': true, 'ratings-mutation': true, 'lists-mutation': true, 'import-mutation': true })
export class PublicMarathonSharesController {
  constructor(private readonly shares: MarathonSharesService) {}

  @Public()
  @Get(':shareId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  read(@Param() { shareId }: ShareIdParam, @Query('images') images?: string,
    @Query('progress') progress?: string): Promise<SharedMarathon> {
    return this.shares.read(shareId, { images: images === 'true', progress: progress === 'true' });
  }

  @Post(':shareId/copy')
  @Header('Cache-Control', 'no-store')
  copy(@CurrentUser() userId: string, @Param() { shareId }: ShareIdParam): Promise<{ listId: string }> {
    return this.shares.copy(userId, shareId);
  }
}

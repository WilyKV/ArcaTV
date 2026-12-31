import { BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, Put, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { listIdParamSchema, marathonShareIdSchema, publishMarathonShareSchema, type SharedMarathon } from '@arcatv/shared';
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
  status(@CurrentUser() userId: string, @Param() { listId }: SharedSourceParam): Promise<{ shareId: string | null }> {
    return this.shares.status(userId, listId);
  }

  @Put()
  @Header('Cache-Control', 'no-store')
  publish(@CurrentUser() userId: string, @Param() { listId }: SharedSourceParam, @Body() input: unknown): Promise<{ shareId: string }> {
    const parsed = publishMarathonShareSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Invalid marathon share.');
    return this.shares.publish(userId, listId, parsed.data);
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
  read(@Param() { shareId }: ShareIdParam): Promise<SharedMarathon> {
    return this.shares.read(shareId);
  }

  @Post(':shareId/copy')
  @Header('Cache-Control', 'no-store')
  copy(@CurrentUser() userId: string, @Param() { shareId }: ShareIdParam): Promise<{ listId: string }> {
    return this.shares.copy(userId, shareId);
  }
}

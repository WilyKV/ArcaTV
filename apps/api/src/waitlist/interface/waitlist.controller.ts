import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { joinWaitlistResponseSchema, type JoinWaitlistResponse } from '@arcatv/shared';

import { Public } from '../../common/auth/public.decorator.js';
import { JoinWaitlistUseCase } from '../application/use-cases/join-waitlist.use-case.js';
import { JoinWaitlistRequestDto } from './dto/join-waitlist-request.dto.js';

/**
 * Public, unauthenticated cloud-launch waiting list (welcome page). Guarded by
 * the shared 'default' throttler (20/60s/IP) against abuse; every OTHER named
 * bucket is skipped so this route consumes only its own — same isolation
 * pattern as the catalog/account controllers.
 */
@ApiTags('waitlist')
@Controller('waitlist')
@Public()
export class WaitlistController {
  constructor(private readonly joinWaitlistUseCase: JoinWaitlistUseCase) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @SkipThrottle({
    'catalog-search': true,
    'catalog-detail': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ description: 'The e-mail was recorded (idempotent).' })
  async join(@Body() body: JoinWaitlistRequestDto): Promise<JoinWaitlistResponse> {
    await this.joinWaitlistUseCase.execute(body);
    return joinWaitlistResponseSchema.parse({ ok: true });
  }
}

import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseFilters, UseGuards } from '@nestjs/common';
import { ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { referralStatusResponseSchema, type ReferralStatusResponse } from '@arcatv/shared';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { GetReferralStatusUseCase } from '../application/use-cases/get-referral-status.use-case.js';
import { RedeemReferralUseCase } from '../application/use-cases/redeem-referral.use-case.js';
import { RedeemReferralDto } from './dto/redeem-referral.dto.js';
import { ReferralStatusResponseDto } from './dto/referral-status-response.dto.js';
import { ReferralsProblemDetailsDto } from './dto/referrals-problem-details.dto.js';
import { ReferralsErrorFilter } from './referrals-error.filter.js';

// Reuse the shared `ratings-mutation` bucket for the redeem mutation (see
// ratings/comments controllers) — skip every OTHER named throttler.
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
 * Referral ("parrainage") HTTP boundary. NOT `@Public()` — every route needs
 * the global JwtAuthGuard, and `userId` comes only from `@CurrentUser()`
 * (ADR-0009).
 */
@ApiTags('referrals')
@Controller('referrals')
@UseFilters(ReferralsErrorFilter)
export class ReferralsController {
  constructor(
    private readonly getReferralStatus: GetReferralStatusUseCase,
    private readonly redeemReferral: RedeemReferralUseCase,
  ) {}

  @Get('me')
  @ApiResponse({ status: 200, type: ReferralStatusResponseDto, description: "The caller's referral code + counts." })
  async getMine(@CurrentUser() userId: string): Promise<ReferralStatusResponse> {
    const status = await this.getReferralStatus.execute(userId);
    return referralStatusResponseSchema.parse(status);
  }

  @Post('redeem')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'ratings-mutation': { limit: 120, ttl: 60_000 } })
  @SkipThrottle(MUTATION_SKIP_THROTTLE)
  @ApiResponse({ status: 204, description: 'Referral redeemed.' })
  @ApiResponse({ status: 400, type: ReferralsProblemDetailsDto, description: 'Own code (REFERRAL_SELF) or invalid body.' })
  @ApiResponse({ status: 404, type: ReferralsProblemDetailsDto, description: 'Unknown code (REFERRAL_CODE_NOT_FOUND).' })
  @ApiResponse({ status: 409, type: ReferralsProblemDetailsDto, description: 'Already redeemed (REFERRAL_ALREADY_SET).' })
  async redeem(@CurrentUser() userId: string, @Body() body: RedeemReferralDto): Promise<void> {
    await this.redeemReferral.execute({ userId, code: body.code });
  }
}

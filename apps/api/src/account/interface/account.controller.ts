import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  accessTokenResponseSchema,
  registerResponseSchema,
  type AccessTokenResponse,
  type RegisterResponse,
} from '@bingelog/shared';
import type { Request, Response } from 'express';

import { LoginUseCase } from '../application/use-cases/login.use-case.js';
import { LogoutUseCase } from '../application/use-cases/logout.use-case.js';
import { RefreshUseCase } from '../application/use-cases/refresh.use-case.js';
import { RegisterUseCase } from '../application/use-cases/register.use-case.js';
import { Public } from '../../common/auth/public.decorator.js';
import { AccountErrorFilter } from './account-error.filter.js';
import { readCookie } from './cookie.util.js';
import { LoginRequestDto } from './dto/login.dto.js';
import { RegisterRequestDto } from './dto/register.dto.js';

const REFRESH_TOKEN_COOKIE = 'refresh_token';
const REFRESH_TOKEN_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// All four routes are public with respect to the bearer-token JwtAuthGuard:
// register/login obviously (no account yet); refresh/logout authenticate
// via the httpOnly `refresh_token` cookie, never a bearer access token, so
// they must stay reachable with no Authorization header too.
@ApiTags('auth')
@Controller('auth')
@UseFilters(AccountErrorFilter)
@Public()
export class AccountController {
  constructor(
    private readonly registerUseCase: RegisterUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshUseCase: RefreshUseCase,
    private readonly logoutUseCase: LogoutUseCase,
  ) {}

  // InitialPrompt.md §10 rate limiting: max 15 req/60s/IP. Overrides the
  // module's 'default' throttler (set at the login threshold) downward.
  // review M4: skip the catalog throttlers so /auth/* is governed only by
  // 'default', regardless of how those unrelated budgets are configured.
  @Post('register')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @SkipThrottle({ 'catalog-search': true, 'catalog-detail': true })
  async register(@Body() body: RegisterRequestDto): Promise<RegisterResponse> {
    const user = await this.registerUseCase.execute(body);
    return registerResponseSchema.parse(user);
  }

  // InitialPrompt.md §10 rate limiting: max 20 req/60s/IP (the module's
  // 'default' throttler threshold). review M4: see 'register' above.
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ 'catalog-search': true, 'catalog-detail': true })
  async login(
    @Body() body: LoginRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenResponse> {
    const result = await this.loginUseCase.execute(body);
    this.setRefreshTokenCookie(response, result.refreshToken);
    return this.toAccessTokenResponse(result);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenResponse> {
    const refreshToken = readCookie(request.headers.cookie, REFRESH_TOKEN_COOKIE) ?? '';
    const result = await this.refreshUseCase.execute({ refreshToken });
    this.setRefreshTokenCookie(response, result.refreshToken);
    return this.toAccessTokenResponse(result);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const refreshToken = readCookie(request.headers.cookie, REFRESH_TOKEN_COOKIE);
    if (refreshToken !== undefined) {
      await this.logoutUseCase.execute({ refreshToken });
    }
    response.clearCookie(REFRESH_TOKEN_COOKIE, { path: '/' });
  }

  private toAccessTokenResponse(result: { accessToken: string; expiresIn: number }): AccessTokenResponse {
    return accessTokenResponseSchema.parse({
      accessToken: result.accessToken,
      tokenType: 'Bearer',
      expiresIn: result.expiresIn,
    });
  }

  private setRefreshTokenCookie(response: Response, token: string): void {
    response.cookie(REFRESH_TOKEN_COOKIE, token, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
    });
  }
}

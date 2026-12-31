import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  accessTokenResponseSchema,
  meResponseSchema,
  registerResponseSchema,
  twoFactorEnrollResponseSchema,
  type AccessTokenResponse,
  type AccountExport,
  type MeResponse,
  type RegisterResponse,
  type TwoFactorEnrollResponse,
} from '@arcatv/shared';
import type { Request, Response } from 'express';

import { DeleteAccountUseCase } from '../application/use-cases/delete-account.use-case.js';
import { ExportAccountDataUseCase } from '../application/use-cases/export-account-data.use-case.js';
import { ChangePasswordUseCase } from '../application/use-cases/change-password.use-case.js';
import {
  ConfirmTwoFactorUseCase,
  DisableTwoFactorUseCase,
  EnrollTwoFactorUseCase,
} from '../application/use-cases/two-factor.use-cases.js';
import { GetMeUseCase } from '../application/use-cases/get-me.use-case.js';
import { LoginUseCase } from '../application/use-cases/login.use-case.js';
import { LogoutUseCase } from '../application/use-cases/logout.use-case.js';
import { RefreshUseCase } from '../application/use-cases/refresh.use-case.js';
import { RegisterUseCase } from '../application/use-cases/register.use-case.js';
import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import { Public } from '../../common/auth/public.decorator.js';
import { AccountErrorFilter } from './account-error.filter.js';
import { readCookie } from './cookie.util.js';
import { buildRefreshTokenCookieOptions } from './refresh-cookie-options.js';
import { ChangePasswordRequestDto } from './dto/change-password.dto.js';
import { ConfirmTwoFactorRequestDto } from './dto/confirm-two-factor.dto.js';
import { DeleteAccountRequestDto } from './dto/delete-account.dto.js';
import { DisableTwoFactorRequestDto } from './dto/disable-two-factor.dto.js';
import { EnrollTwoFactorRequestDto } from './dto/enroll-two-factor.dto.js';
import { LoginRequestDto } from './dto/login.dto.js';
import { RegisterRequestDto } from './dto/register.dto.js';

const REFRESH_TOKEN_COOKIE = 'refresh_token';
const AUTH_THROTTLE = {
  'catalog-search': true,
  'catalog-detail': true,
  'tracking-mutation': true,
  'favorites-mutation': true,
  'lists-mutation': true,
  'ratings-mutation': true,
  'import-mutation': true,
};

// register/login/refresh/logout are each individually public with respect to
// the bearer-token JwtAuthGuard: register/login obviously (no account yet);
// refresh/logout authenticate via the httpOnly `refresh_token` cookie, never
// a bearer access token, so they must stay reachable with no Authorization
// header too. `me` is deliberately NOT public — it must fall through to the
// global JwtAuthGuard, which is why @Public() lives per-route rather than on
// the class.
@ApiTags('auth')
@Controller('auth')
@UseFilters(AccountErrorFilter)
export class AccountController {
  constructor(
    private readonly registerUseCase: RegisterUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshUseCase: RefreshUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly getMeUseCase: GetMeUseCase,
    private readonly deleteAccountUseCase: DeleteAccountUseCase,
    private readonly exportAccountDataUseCase: ExportAccountDataUseCase,
    private readonly changePasswordUseCase: ChangePasswordUseCase,
    private readonly enrollTwoFactorUseCase: EnrollTwoFactorUseCase,
    private readonly confirmTwoFactorUseCase: ConfirmTwoFactorUseCase,
    private readonly disableTwoFactorUseCase: DisableTwoFactorUseCase,
  ) {}

  // InitialPrompt.md §10 rate limiting: max 15 req/60s/IP. Overrides the
  // module's 'default' throttler (set at the login threshold) downward.
  // review M4: skip the catalog throttlers so /auth/* is governed only by
  // 'default', regardless of how those unrelated budgets are configured.
  @Post('register')
  @Public()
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
  @Public()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ 'catalog-search': true, 'catalog-detail': true })
  async login(
    @Body() body: LoginRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenResponse> {
    const result = await this.loginUseCase.execute({
      email: body.email,
      password: body.password,
      ...(body.totp !== undefined ? { totp: body.totp } : {}),
    });
    this.setRefreshTokenCookie(response, result.refreshToken);
    return this.toAccessTokenResponse(result);
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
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
  @Public()
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const refreshToken = readCookie(request.headers.cookie, REFRESH_TOKEN_COOKIE);
    if (refreshToken !== undefined) {
      await this.logoutUseCase.execute({ refreshToken });
    }
    this.clearRefreshTokenCookie(response);
  }

  // No @Public() here, deliberately: this route must be gated by the global
  // JwtAuthGuard so only a valid bearer access token can resolve @CurrentUser().
  @Get('me')
  async me(@CurrentUser() userId: string): Promise<MeResponse> {
    const user = await this.getMeUseCase.execute(userId);
    return meResponseSchema.parse(user);
  }

  // No @Public() here: gated by the global JwtAuthGuard. Re-confirms the
  // current password before changing it; 204 on success.
  @Patch('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle(AUTH_THROTTLE)
  async changePassword(
    @CurrentUser() userId: string,
    @Body() body: ChangePasswordRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.changePasswordUseCase.execute({
      userId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });
    this.clearRefreshTokenCookie(response);
  }

  // 2FA management — all gated by the global JwtAuthGuard (@CurrentUser()).
  @Post('2fa/enroll')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(ThrottlerGuard)
  @SkipThrottle(AUTH_THROTTLE)
  async enrollTwoFactor(@CurrentUser() userId: string, @Body() body: EnrollTwoFactorRequestDto): Promise<TwoFactorEnrollResponse> {
    return twoFactorEnrollResponseSchema.parse(await this.enrollTwoFactorUseCase.execute({
      userId, password: body.password, ...(body.totp === undefined ? {} : { totp: body.totp }),
    }));
  }

  @Post('2fa/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle(AUTH_THROTTLE)
  async confirmTwoFactor(
    @CurrentUser() userId: string, @Body() body: ConfirmTwoFactorRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.confirmTwoFactorUseCase.execute({ userId, code: body.code });
    this.clearRefreshTokenCookie(response);
  }

  @Post('2fa/disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle(AUTH_THROTTLE)
  async disableTwoFactor(
    @CurrentUser() userId: string, @Body() body: DisableTwoFactorRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.disableTwoFactorUseCase.execute({ userId, password: body.password, totp: body.totp });
    this.clearRefreshTokenCookie(response);
  }

  // No @Public() here either: the personal-data export must only ever be
  // reachable with a valid bearer access token (JwtAuthGuard), exactly like
  // `me`. Declared as its own static segment ('me/export'), distinct from
  // 'me' — no routing ambiguity between the two.
  @Get('me/export')
  @Header('Cache-Control', 'no-store')
  async exportMe(@CurrentUser() userId: string, @Query('shareProgress') progress?: string): Promise<AccountExport> {
    const data = await this.exportAccountDataUseCase.execute(userId);
    if (progress === 'true' || data.sharedMarathons === undefined) return data;
    // Keep downloadable exports usable from versions with the original strict share schema.
    return { ...data, sharedMarathons: data.sharedMarathons.map(({ ownerProgress: _ownerProgress, ...share }) => share) };
  }

  // No @Public() here either: permanent erasure must only ever be reachable
  // with a valid bearer access token (JwtAuthGuard), exactly like `me`.
  @Delete('me')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle(AUTH_THROTTLE)
  async deleteMe(
    @CurrentUser() userId: string,
    @Body() body: DeleteAccountRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.deleteAccountUseCase.execute(userId, body.password);
    this.clearRefreshTokenCookie(response);
  }

  private clearRefreshTokenCookie(response: Response): void {
    const { maxAge: _maxAge, ...clearCookieOptions } = buildRefreshTokenCookieOptions(
      process.env['NODE_ENV'],
    );
    response.clearCookie(REFRESH_TOKEN_COOKIE, clearCookieOptions);
  }

  private toAccessTokenResponse(result: { accessToken: string; expiresIn: number }): AccessTokenResponse {
    return accessTokenResponseSchema.parse({
      accessToken: result.accessToken,
      tokenType: 'Bearer',
      expiresIn: result.expiresIn,
    });
  }

  private setRefreshTokenCookie(response: Response, token: string): void {
    const options = buildRefreshTokenCookieOptions(process.env['NODE_ENV']);
    response.cookie(REFRESH_TOKEN_COOKIE, token, options);
  }
}

import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { assistantConsentDecisionSchema, assistantTokenParamSchema, oauthRequestParamSchema, type AssistantTokenInfo } from '@arcatv/shared';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { createZodDto } from 'nestjs-zod';

import { readCookie } from '../account/interface/cookie.util.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { AssistantOAuthService, consentCookieName } from './assistant-oauth.service.js';

class ConsentParamsDto extends createZodDto(oauthRequestParamSchema) {}
class ConsentDecisionDto extends createZodDto(assistantConsentDecisionSchema) {}
class ConnectionParamsDto extends createZodDto(assistantTokenParamSchema) {}

@Controller('assistant/oauth')
@UseGuards(ThrottlerGuard)
export class AssistantOAuthController {
  constructor(private readonly oauth: AssistantOAuthService) {}

  @Get('consent/:requestId')
  @Header('Cache-Control', 'no-store')
  getConsent(@CurrentUser() userId: string, @Param() params: ConsentParamsDto, @Req() req: Request) {
    return this.oauth.getConsent(userId, params.requestId, readCookie(req.headers.cookie, consentCookieName(params.requestId)));
  }

  @Post('consent/:requestId')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  decide(
    @CurrentUser() userId: string, @Param() params: ConsentParamsDto, @Body() input: ConsentDecisionDto, @Req() req: Request,
  ) {
    return this.oauth.decide(userId, params.requestId, readCookie(req.headers.cookie, consentCookieName(params.requestId)), input.decision);
  }

  @Get('connections')
  @Header('Cache-Control', 'no-store')
  async listConnections(@CurrentUser() userId: string): Promise<{ connections: AssistantTokenInfo[] }> {
    return { connections: await this.oauth.listConnections(userId) };
  }

  @Delete('connections/:tokenId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  revoke(@CurrentUser() userId: string, @Param() params: ConnectionParamsDto): Promise<void> {
    return this.oauth.revokeConnection(userId, params.tokenId);
  }
}

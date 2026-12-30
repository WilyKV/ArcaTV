import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { assistantTokenParamSchema, createAssistantTokenSchema, type AssistantTokenInfo } from '@arcatv/shared';
import { createZodDto } from 'nestjs-zod';

import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { AssistantTokensService } from './assistant-tokens.service.js';

class CreateAssistantTokenDto extends createZodDto(createAssistantTokenSchema) {}
class AssistantTokenParamDto extends createZodDto(assistantTokenParamSchema) {}

@Controller('assistant/tokens')
@UseGuards(ThrottlerGuard)
export class AssistantTokensController {
  constructor(private readonly tokens: AssistantTokensService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentUser() userId: string): Promise<{ tokens: AssistantTokenInfo[] }> {
    return { tokens: await this.tokens.list(userId) };
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  create(
    @CurrentUser() userId: string,
    @Body() input: CreateAssistantTokenDto,
  ): Promise<AssistantTokenInfo & { token: string }> {
    return this.tokens.create(userId, input);
  }

  @Delete(':tokenId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  revoke(@CurrentUser() userId: string, @Param() params: AssistantTokenParamDto): Promise<void> {
    return this.tokens.revoke(userId, params.tokenId);
  }
}

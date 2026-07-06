import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { healthResponseSchema, type HealthResponse } from '@bingelog/shared';

import { Public } from '../common/auth/public.decorator.js';

@ApiTags('health')
@Controller('health')
@Public()
export class HealthController {
  private readonly startedAt = Date.now();

  @Get()
  @ApiOkResponse({ description: 'The API is up and serving requests.' })
  getHealth(): HealthResponse {
    return healthResponseSchema.parse({
      status: 'ok',
      uptimeSeconds: (Date.now() - this.startedAt) / 1000,
      timestamp: new Date().toISOString(),
    });
  }
}

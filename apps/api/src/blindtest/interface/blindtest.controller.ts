import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { audioPreviewResponseSchema, type AudioPreviewResponse } from '@arcatv/shared';

import { GetAudioPreviewUseCase } from '../application/use-cases/get-audio-preview.use-case.js';
import { AudioPreviewQueryDto } from './dto/audio-preview-query.dto.js';

/**
 * Blind test HTTP boundary. Currently a single route: resolving a 30s audio
 * preview for a title (the audio guessing mode). It calls an external music
 * catalog on a cache-miss-equivalent basis, so it shares the finite
 * 'catalog-detail' per-IP budget rather than introducing a new throttler bucket
 * (which would force a `@SkipThrottle` edit on every other controller). Requires
 * auth (the global JWT guard) — no `@Public()` — even though it carries no user
 * data, since it's an in-app feature and the outbound lookup should be gated.
 */
@ApiTags('blindtest')
@Controller('blindtest')
export class BlindTestController {
  constructor(private readonly getAudioPreviewUseCase: GetAudioPreviewUseCase) {}

  @Get('audio')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'catalog-detail': { limit: 60, ttl: 60_000 } })
  @SkipThrottle({
    default: true,
    'catalog-search': true,
    'tracking-mutation': true,
    'favorites-mutation': true,
    'lists-mutation': true,
    'ratings-mutation': true,
    'import-mutation': true,
  })
  @ApiOkResponse({ description: 'A 30s preview URL for the title, or null when none was found.' })
  @ApiResponse({ status: 400, description: 'Invalid title/mediaType/year (validated before any outbound call).' })
  async getAudioPreview(@Query() query: AudioPreviewQueryDto): Promise<AudioPreviewResponse> {
    return audioPreviewResponseSchema.parse(await this.getAudioPreviewUseCase.execute(query));
  }
}

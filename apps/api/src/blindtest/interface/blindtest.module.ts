import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';

import { THROTTLER_CONFIG } from '../../common/throttler/throttler.config.js';
import { AUDIO_PREVIEW_PROVIDER } from '../application/ports/audio-preview-provider.port.js';
import { GetAudioPreviewUseCase } from '../application/use-cases/get-audio-preview.use-case.js';
import { ItunesAudioProvider } from '../infrastructure/itunes-audio-provider.js';
import { BlindTestController } from './blindtest.controller.js';

/**
 * Blind test module — the audio-preview lookup for the audio guessing mode.
 * Imports `ThrottlerModule.forRoot(THROTTLER_CONFIG)` with the SAME shared
 * constant as the other modules so all registrations hash identically and
 * collapse into one global instance (see throttler.config.ts's doc comment).
 */
const DEFAULT_ITUNES_API_BASE_URL = 'https://itunes.apple.com';

@Module({
  imports: [ThrottlerModule.forRoot(THROTTLER_CONFIG)],
  controllers: [BlindTestController],
  providers: [
    {
      provide: AUDIO_PREVIEW_PROVIDER,
      inject: [ConfigService],
      // A missing/overridden base URL must never break app bootstrap — the
      // provider is only ever exercised by an actual audio lookup, which
      // degrades to `null` (poster fallback) on any failure.
      useFactory: (config: ConfigService): ItunesAudioProvider =>
        new ItunesAudioProvider({
          apiBaseUrl: config.get<string>('ITUNES_API_BASE_URL') ?? DEFAULT_ITUNES_API_BASE_URL,
        }),
    },
    {
      provide: GetAudioPreviewUseCase,
      inject: [AUDIO_PREVIEW_PROVIDER],
      useFactory: (provider: ItunesAudioProvider): GetAudioPreviewUseCase =>
        new GetAudioPreviewUseCase({ provider }),
    },
  ],
})
export class BlindTestModule {}

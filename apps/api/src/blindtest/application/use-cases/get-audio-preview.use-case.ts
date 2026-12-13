import type { AudioPreviewQuery, AudioPreviewResponse } from '@arcatv/shared';

import type { AudioPreviewProviderPort } from '../ports/audio-preview-provider.port.js';

/**
 * Backs `GET /blindtest/audio`: asks the provider for a 30s preview of a title
 * and normalizes the result into the wire response. A missing preview is a
 * valid response (`previewUrl: null`), never a 404/503 — see the port doc.
 */
export interface GetAudioPreviewUseCaseDeps {
  provider: AudioPreviewProviderPort;
}

export class GetAudioPreviewUseCase {
  constructor(private readonly deps: GetAudioPreviewUseCaseDeps) {}

  async execute(query: AudioPreviewQuery): Promise<AudioPreviewResponse> {
    const preview = await this.deps.provider.search(query);
    if (preview === null) {
      return { previewUrl: null, trackName: null, artistName: null };
    }
    return {
      previewUrl: preview.previewUrl,
      trackName: preview.trackName,
      artistName: preview.artistName,
    };
  }
}

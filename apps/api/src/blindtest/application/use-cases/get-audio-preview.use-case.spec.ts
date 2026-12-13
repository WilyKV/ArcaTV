import { describe, expect, it, jest } from '@jest/globals';

import type { AudioPreviewProviderPort } from '../ports/audio-preview-provider.port.js';
import { GetAudioPreviewUseCase } from './get-audio-preview.use-case.js';

function useCaseWith(provider: AudioPreviewProviderPort): GetAudioPreviewUseCase {
  return new GetAudioPreviewUseCase({ provider });
}

describe('GetAudioPreviewUseCase', () => {
  it('maps a found preview onto the response shape', async () => {
    const provider: AudioPreviewProviderPort = {
      search: jest.fn<AudioPreviewProviderPort['search']>().mockResolvedValue({
        previewUrl: 'https://audio.example/clip.m4a',
        trackName: 'Theme',
        artistName: 'Composer',
      }),
    };

    const result = await useCaseWith(provider).execute({ title: 'Fringe', mediaType: 'show' });
    expect(result).toEqual({ previewUrl: 'https://audio.example/clip.m4a', trackName: 'Theme', artistName: 'Composer' });
  });

  it('returns an all-null response when the provider finds nothing', async () => {
    const provider: AudioPreviewProviderPort = {
      search: jest.fn<AudioPreviewProviderPort['search']>().mockResolvedValue(null),
    };

    const result = await useCaseWith(provider).execute({ title: 'Obscure', mediaType: 'movie' });
    expect(result).toEqual({ previewUrl: null, trackName: null, artistName: null });
  });
});

import { audioPreviewResponseSchema, type AudioPreviewResponse, type TrackedItemMediaType } from '@arcatv/shared';

import { apiRequestParsed } from '../client.js';

/**
 * Resolves a 30s audio preview for a title (the blind test's audio mode). The
 * server returns `previewUrl: null` when nothing was found — a normal outcome
 * the player treats as "fall back to the poster", never an error.
 */
export async function getAudioPreview(
  title: string,
  mediaType: TrackedItemMediaType,
  year?: number | null,
): Promise<AudioPreviewResponse> {
  const query: Record<string, string | number | undefined> = { title, mediaType };
  if (year !== null && year !== undefined) query['year'] = year;
  return apiRequestParsed(audioPreviewResponseSchema, '/blindtest/audio', { auth: true, query });
}

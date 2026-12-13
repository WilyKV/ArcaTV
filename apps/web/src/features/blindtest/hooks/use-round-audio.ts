import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { AudioPreviewResponse, BlindTestRound } from '@arcatv/shared';

import { getAudioPreview } from '../../../lib/api/endpoints/blindtest.api.js';

/**
 * Lazily fetches a round's 30s audio preview (audio mode only). Cached forever
 * per (mediaType, tmdbId, title); a null `previewUrl` lets the player fall back
 * to the poster for that round rather than a silent, unplayable round.
 */
export function useRoundAudio(round: BlindTestRound): UseQueryResult<AudioPreviewResponse> {
  return useQuery({
    queryKey: ['blindtest', 'audio', round.mediaType, round.tmdbId, round.title],
    enabled: round.visualMode === 'audio',
    staleTime: Infinity,
    queryFn: () => getAudioPreview(round.title, round.mediaType, round.year),
  });
}

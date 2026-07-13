import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { NextEpisodeResponse } from '@arcatv/shared';

import { getNextEpisode } from '../../../lib/api/endpoints/tracking.storage.js';

export interface UseNextEpisodeOptions {
  readonly enabled?: boolean;
}

export function useNextEpisode(
  trackedItemId: string,
  options?: UseNextEpisodeOptions,
): UseQueryResult<NextEpisodeResponse> {
  return useQuery({
    queryKey: ['tracking', 'next-episode', trackedItemId],
    queryFn: () => getNextEpisode(trackedItemId),
    enabled: options?.enabled ?? true,
  });
}

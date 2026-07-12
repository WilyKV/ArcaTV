import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { WatchProvidersResponse } from '@bingelog/shared';

import { getWatchProviders } from '../../../lib/api/endpoints/catalog.api.js';

export function useWatchProviders(
  mediaType: 'show' | 'movie',
  tmdbId: number | undefined,
  region?: string,
): UseQueryResult<WatchProvidersResponse> {
  return useQuery({
    queryKey: ['catalog', 'watch-providers', mediaType, tmdbId, region],
    queryFn: () => getWatchProviders(mediaType, tmdbId as number, region),
    enabled: tmdbId !== undefined,
  });
}

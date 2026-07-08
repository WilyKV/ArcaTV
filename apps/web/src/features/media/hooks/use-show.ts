import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { ShowAggregate } from '@bingelog/shared';

import { getShow } from '../../../lib/api/endpoints/catalog.api.js';

export function useShow(tmdbId: number): UseQueryResult<ShowAggregate> {
  return useQuery({
    queryKey: ['catalog', 'show', tmdbId],
    queryFn: () => getShow(tmdbId),
  });
}

import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { MovieAggregate } from '@bingelog/shared';

import { getMovie } from '../../../lib/api/endpoints/catalog.api.js';

export function useMovie(tmdbId: number): UseQueryResult<MovieAggregate> {
  return useQuery({
    queryKey: ['catalog', 'movie', tmdbId],
    queryFn: () => getMovie(tmdbId),
  });
}

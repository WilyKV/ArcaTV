import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { BlindTestRound } from '@arcatv/shared';

import { getMovie, getShow } from '../../../lib/api/endpoints/catalog.api.js';

/**
 * Lazily fetches a round's overview text, needed only for `synopsis` rounds (the
 * library read model doesn't carry it). Cached forever per (mediaType, tmdbId);
 * a `null`/missing overview lets the player fall back to the poster for that
 * round rather than showing an empty prompt.
 */
export function useRoundOverview(round: BlindTestRound): UseQueryResult<string | null> {
  return useQuery({
    queryKey: ['blindtest', 'overview', round.mediaType, round.tmdbId],
    enabled: round.visualMode === 'synopsis',
    staleTime: Infinity,
    queryFn: async (): Promise<string | null> => {
      if (round.mediaType === 'show') {
        const aggregate = await getShow(round.tmdbId);
        return aggregate.show.overview;
      }
      const aggregate = await getMovie(round.tmdbId);
      return aggregate.movie.overview;
    },
  });
}

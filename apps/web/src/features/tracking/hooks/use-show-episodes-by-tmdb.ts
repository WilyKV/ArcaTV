import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { ShowEpisodesViewResponse } from '@arcatv/shared';

import { getShowEpisodesByTmdb } from '../../../lib/api/endpoints/tracking.storage.js';

/**
 * The seasons/episodes tree (merged with watch status) for a show by TMDB id —
 * available whether or not the show is tracked, so a fiche can always display
 * and check off episodes.
 */
export function useShowEpisodesByTmdb(tmdbId: number): UseQueryResult<ShowEpisodesViewResponse> {
  return useQuery({
    queryKey: ['tracking', 'episodes-by-tmdb', tmdbId],
    queryFn: () => getShowEpisodesByTmdb(tmdbId),
  });
}

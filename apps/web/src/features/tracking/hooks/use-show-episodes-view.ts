import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { ShowEpisodesViewResponse } from '@bingelog/shared';

import { getShowEpisodesView } from '../../../lib/api/endpoints/tracking.api.js';

export function useShowEpisodesView(
  trackedItemId: string | undefined,
): UseQueryResult<ShowEpisodesViewResponse> {
  return useQuery({
    queryKey: ['tracking', 'episodes-view', trackedItemId],
    queryFn: () => getShowEpisodesView(trackedItemId as string),
    enabled: trackedItemId !== undefined,
  });
}

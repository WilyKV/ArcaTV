import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { UpcomingEpisodesResponse } from '@arcatv/shared';

import { getUpcoming } from '../../../lib/api/endpoints/tracking.storage.js';

export function useUpcoming(): UseQueryResult<UpcomingEpisodesResponse> {
  return useQuery({
    queryKey: ['tracking', 'upcoming'],
    queryFn: () => getUpcoming(),
  });
}

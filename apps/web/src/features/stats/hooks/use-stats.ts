import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { StatsResponse } from '@arcatv/shared';

import { getStats } from '../../../lib/api/endpoints/tracking.storage.js';

export function useStats(): UseQueryResult<StatsResponse> {
  return useQuery({
    queryKey: ['tracking', 'stats'],
    queryFn: getStats,
  });
}

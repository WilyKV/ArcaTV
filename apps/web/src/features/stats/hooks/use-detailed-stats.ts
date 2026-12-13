import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { getWatchPoints } from '../../../lib/api/endpoints/tracking.storage.js';
import { computeDetailedStats, type DetailedStats } from '../detailed-stats.js';

/**
 * Enriched, time-series stats computed on-device from the raw watch history.
 * Resolves to null for cloud accounts (no list-all-watches endpoint yet), so
 * the Stats page renders the detailed charts only when data is available.
 */
export function useDetailedStats(): UseQueryResult<DetailedStats | null> {
  return useQuery({
    queryKey: ['tracking', 'stats', 'detailed'],
    queryFn: async (): Promise<DetailedStats | null> => {
      const points = await getWatchPoints();
      return points === null ? null : computeDetailedStats(points, new Date());
    },
  });
}

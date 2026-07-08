import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { ProgressResponse } from '@bingelog/shared';

import { getProgress } from '../../../lib/api/endpoints/tracking.api.js';

export interface UseProgressOptions {
  readonly enabled?: boolean;
}

export function useProgress(
  trackedItemId: string,
  options?: UseProgressOptions,
): UseQueryResult<ProgressResponse> {
  return useQuery({
    queryKey: ['tracking', 'progress', trackedItemId],
    queryFn: () => getProgress(trackedItemId),
    enabled: options?.enabled ?? true,
  });
}

import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';

import type { BulkMarkWatchedResponse } from '@arcatv/shared';

import { markSeasonWatched } from '../../../lib/api/endpoints/tracking.storage.js';

export function useMarkSeasonWatched(
  trackedItemId: string,
): UseMutationResult<BulkMarkWatchedResponse, Error, number> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (seasonNumber: number) => markSeasonWatched(trackedItemId, seasonNumber),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'progress', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'next-episode', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'episodes-view', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      void queryClient.invalidateQueries({ queryKey: ['gamification'] });
    },
  });
}

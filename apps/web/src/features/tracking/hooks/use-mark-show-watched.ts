import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';

import type { BulkMarkWatchedResponse } from '@arcatv/shared';

import { markShowWatched } from '../../../lib/api/endpoints/tracking.storage.js';

/**
 * Marks a whole show watched ("Déjà regardé" at the series level). Invalidates
 * progress / next-episode / episodes-view / library so the fiche reflects the
 * now-complete show.
 */
export function useMarkShowWatched(
  trackedItemId: string,
): UseMutationResult<BulkMarkWatchedResponse, Error, void> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => markShowWatched(trackedItemId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'progress', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'next-episode', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'episodes-view', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      void queryClient.invalidateQueries({ queryKey: ['gamification'] });
    },
  });
}

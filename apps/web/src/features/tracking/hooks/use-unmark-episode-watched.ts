import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';

import { unmarkEpisodeWatched } from '../../../lib/api/endpoints/tracking.storage.js';

export function useUnmarkEpisodeWatched(trackedItemId: string): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (episodeId: string) => unmarkEpisodeWatched(episodeId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'progress', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'next-episode', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'episodes-view', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      void queryClient.invalidateQueries({ queryKey: ['gamification'] });
    },
  });
}

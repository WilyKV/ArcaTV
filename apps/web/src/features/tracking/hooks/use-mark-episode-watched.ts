import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';

import type { EpisodeWatchResponse } from '@arcatv/shared';

import { markEpisodeWatched } from '../../../lib/api/endpoints/tracking.storage.js';

export interface MarkEpisodeWatchedVars {
  readonly episodeId: string;
  readonly watchedAt?: string;
}

function callMarkEpisodeWatched(vars: MarkEpisodeWatchedVars): Promise<EpisodeWatchResponse> {
  return markEpisodeWatched(vars.episodeId, vars.watchedAt !== undefined ? { watchedAt: vars.watchedAt } : undefined);
}

export function useMarkEpisodeWatched(
  trackedItemId: string,
): UseMutationResult<EpisodeWatchResponse, Error, MarkEpisodeWatchedVars> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: callMarkEpisodeWatched,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'progress', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'next-episode', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['tracking', 'episodes-view', trackedItemId] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      void queryClient.invalidateQueries({ queryKey: ['gamification'] });
    },
  });
}

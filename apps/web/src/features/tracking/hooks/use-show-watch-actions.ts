import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { LibraryItem } from '@arcatv/shared';

import {
  addTrackedItem,
  markEpisodeWatched,
  markSeasonWatched,
  unmarkEpisodeWatched,
} from '../../../lib/api/endpoints/tracking.api.js';

export interface ShowWatchActions {
  readonly toggleEpisode: (episodeId: string, nextWatched: boolean) => void;
  readonly markSeason: (seasonNumber: number) => void;
  readonly isBusy: boolean;
}

/**
 * Watch actions for a show fiche that work whether or not the show is already
 * tracked. Marking an episode or a season auto-adds the show to the library
 * first (TV Time behaviour: checking an episode implies you follow the show),
 * then performs the mark. Unmarking never needs a tracked item. All mutations
 * invalidate the tracking + library caches so the accordion, progress bar and
 * library refresh.
 */
export function useShowWatchActions(tmdbId: number, tracked: LibraryItem | null): ShowWatchActions {
  const queryClient = useQueryClient();

  function invalidate(): void {
    void queryClient.invalidateQueries({ queryKey: ['tracking'] });
    void queryClient.invalidateQueries({ queryKey: ['library'] });
  }

  async function ensureTracked(): Promise<string> {
    if (tracked !== null) {
      return tracked.trackedItemId;
    }
    const created = await addTrackedItem({ tmdbId, mediaType: 'show', status: 'WATCHING' });
    return created.id;
  }

  const toggleMutation = useMutation({
    mutationFn: async ({ episodeId, nextWatched }: { episodeId: string; nextWatched: boolean }) => {
      if (nextWatched) {
        await ensureTracked();
        await markEpisodeWatched(episodeId);
      } else {
        await unmarkEpisodeWatched(episodeId);
      }
    },
    onSuccess: invalidate,
  });

  const seasonMutation = useMutation({
    mutationFn: async (seasonNumber: number) => {
      const trackedItemId = await ensureTracked();
      await markSeasonWatched(trackedItemId, seasonNumber);
    },
    onSuccess: invalidate,
  });

  return {
    toggleEpisode: (episodeId, nextWatched) => toggleMutation.mutate({ episodeId, nextWatched }),
    markSeason: (seasonNumber) => seasonMutation.mutate(seasonNumber),
    isBusy: toggleMutation.isPending || seasonMutation.isPending,
  };
}

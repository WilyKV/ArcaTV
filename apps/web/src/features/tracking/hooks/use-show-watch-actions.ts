import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { LibraryItem } from '@arcatv/shared';

import {
  addTrackedItem,
  markEpisodeWatched,
  markSeasonWatched,
  setSeasonIgnored,
  unmarkEpisodeWatched,
  unmarkSeasonWatched,
} from '../../../lib/api/endpoints/tracking.storage.js';

export interface ShowWatchActions {
  readonly toggleEpisode: (episodeId: string, nextWatched: boolean) => void;
  readonly toggleSeason: (seasonNumber: number, nextWatched: boolean) => void;
  readonly setIgnored: (season: number, ignored: boolean) => void;
  readonly preferenceError: boolean;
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
    void queryClient.invalidateQueries({ queryKey: ['gamification'] });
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
    mutationFn: async ({ seasonNumber, nextWatched }: { seasonNumber: number; nextWatched: boolean }) => {
      if (nextWatched) {
        const trackedItemId = await ensureTracked();
        await markSeasonWatched(trackedItemId, seasonNumber);
      } else if (tracked !== null) {
        // Nothing to unmark on a show that isn't tracked yet.
        await unmarkSeasonWatched(tracked.trackedItemId, seasonNumber);
      }
    },
    onSuccess: invalidate,
  });

  const preference = useMutation({
    mutationFn: async ({ season, ignored }: { season: number; ignored: boolean }) => {
      await setSeasonIgnored(await ensureTracked(), season, ignored);
    },
    onSettled: invalidate,
  });

  return {
    setIgnored: (season, ignored) => preference.mutate({ season, ignored }),
    preferenceError: preference.isError,
    toggleEpisode: (episodeId, nextWatched) => toggleMutation.mutate({ episodeId, nextWatched }),
    toggleSeason: (seasonNumber, nextWatched) => seasonMutation.mutate({ seasonNumber, nextWatched }),
    isBusy: preference.isPending || toggleMutation.isPending || seasonMutation.isPending,
  };
}

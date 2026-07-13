import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';

import type { TrackStatus, TrackedItemResponse } from '@arcatv/shared';

import { updateTrackedItemStatus } from '../../../lib/api/endpoints/tracking.storage.js';

/**
 * Changes an existing tracked item's status (e.g. to PLANNED for "À voir" or
 * COMPLETED for a movie's "Déjà regardé"). Invalidates the library caches so
 * the fiche's derived state and the action bar refresh.
 */
export function useUpdateTrackedItemStatus(
  trackedItemId: string,
): UseMutationResult<TrackedItemResponse, Error, TrackStatus> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (status: TrackStatus) => updateTrackedItemStatus(trackedItemId, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });
}

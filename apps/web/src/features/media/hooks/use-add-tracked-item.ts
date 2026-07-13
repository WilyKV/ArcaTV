import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';

import type { TrackedItemResponse } from '@arcatv/shared';

import { addTrackedItem, type AddTrackedItemInput } from '../../../lib/api/endpoints/tracking.storage.js';

export function useAddTrackedItem(): UseMutationResult<TrackedItemResponse, Error, AddTrackedItemInput> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: AddTrackedItemInput) => addTrackedItem(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });
}

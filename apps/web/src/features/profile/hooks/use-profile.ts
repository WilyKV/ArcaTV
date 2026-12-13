import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';

import type { ProfileResponse, UpdateProfile } from '@arcatv/shared';

import { getProfile, updateProfile } from '../../../lib/api/endpoints/profile.api.js';

export function useProfile(): UseQueryResult<ProfileResponse> {
  return useQuery({ queryKey: ['profile', 'me'], queryFn: getProfile });
}

export function useUpdateProfile(): UseMutationResult<ProfileResponse, Error, UpdateProfile> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateProfile) => updateProfile(input),
    onSuccess: (updated) => {
      queryClient.setQueryData(['profile', 'me'], updated);
    },
  });
}

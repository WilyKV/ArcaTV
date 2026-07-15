import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';

import type { ReferralStatusResponse } from '@arcatv/shared';

import { getReferralStatus, redeemReferral } from '../../../lib/api/endpoints/referrals.api.js';

export function useReferralStatus(options?: { enabled?: boolean }): UseQueryResult<ReferralStatusResponse> {
  return useQuery({
    queryKey: ['referrals', 'me'],
    queryFn: getReferralStatus,
    enabled: options?.enabled ?? true,
  });
}

export function useRedeemReferral(): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => redeemReferral(code),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['referrals', 'me'] });
    },
  });
}

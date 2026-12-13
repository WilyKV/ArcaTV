import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';

import type { AdminOverviewResponse, AdminUsersResponse } from '@arcatv/shared';

import { getAdminOverview, getAdminUsers, setUserAdmin } from '../../../lib/api/endpoints/admin.api.js';

export function useAdminOverview(): UseQueryResult<AdminOverviewResponse> {
  return useQuery({ queryKey: ['admin', 'overview'], queryFn: getAdminOverview });
}

export function useAdminUsers(search: string, page: number): UseQueryResult<AdminUsersResponse> {
  return useQuery({
    queryKey: ['admin', 'users', search, page],
    queryFn: () => getAdminUsers({ search, page }),
  });
}

export function useSetUserAdmin(): UseMutationResult<void, Error, { userId: string; isAdmin: boolean }> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, isAdmin }: { userId: string; isAdmin: boolean }) => setUserAdmin(userId, isAdmin),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });
}

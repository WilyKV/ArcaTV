import {
  adminOverviewResponseSchema,
  adminUsersResponseSchema,
  issueInvitationResponseSchema,
  type AdminOverviewResponse,
  type AdminUsersResponse,
  type IssueInvitationResponse,
} from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

export function issueInvitation(email: string): Promise<IssueInvitationResponse> {
  return apiRequestParsed(issueInvitationResponseSchema, '/admin/invitations', {
    method: 'POST',
    auth: true,
    body: { email },
  });
}

export async function getAdminOverview(): Promise<AdminOverviewResponse> {
  return apiRequestParsed(adminOverviewResponseSchema, '/admin/overview', { auth: true });
}

export interface AdminUsersQueryInput {
  readonly search?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export async function getAdminUsers(query: AdminUsersQueryInput = {}): Promise<AdminUsersResponse> {
  const params: Record<string, string | number | undefined> = {};
  if (query.search !== undefined && query.search.length > 0) params['search'] = query.search;
  if (query.page !== undefined) params['page'] = query.page;
  if (query.pageSize !== undefined) params['pageSize'] = query.pageSize;
  return apiRequestParsed(adminUsersResponseSchema, '/admin/users', { auth: true, query: params });
}

export async function setUserAdmin(userId: string, isAdmin: boolean): Promise<void> {
  await apiRequest(`/admin/users/${userId}/admin`, { auth: true, method: 'PATCH', body: { isAdmin } });
}

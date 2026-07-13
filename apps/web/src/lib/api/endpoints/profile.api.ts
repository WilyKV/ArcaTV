import { profileResponseSchema, type ProfileResponse, type UpdateProfile } from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

export async function getProfile(): Promise<ProfileResponse> {
  return apiRequestParsed(profileResponseSchema, '/profile/me', { auth: true });
}

export async function updateProfile(body: UpdateProfile): Promise<ProfileResponse> {
  return apiRequestParsed(profileResponseSchema, '/profile/me', { auth: true, method: 'PATCH', body });
}

export async function followUser(userId: string): Promise<void> {
  await apiRequest(`/profile/follows/${userId}`, { auth: true, method: 'POST' });
}

export async function unfollowUser(userId: string): Promise<void> {
  await apiRequest(`/profile/follows/${userId}`, { auth: true, method: 'DELETE' });
}

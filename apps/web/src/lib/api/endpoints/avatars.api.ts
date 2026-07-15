import {
  avatarListResponseSchema,
  avatarResponseSchema,
  type AvatarResponse,
} from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

/** The admin-managed avatar catalog (available to any authenticated user). */
export async function getAvatars(): Promise<AvatarResponse[]> {
  const { items } = await apiRequestParsed(avatarListResponseSchema, '/avatars', { auth: true });
  return items;
}

/** Admin-only: add an avatar (image is a data-URI). */
export async function createAvatar(input: { label: string; image: string }): Promise<AvatarResponse> {
  return apiRequestParsed(avatarResponseSchema, '/avatars', { auth: true, method: 'POST', body: input });
}

/** Admin-only: remove an avatar from the catalog. */
export async function deleteAvatar(avatarId: string): Promise<void> {
  await apiRequest(`/avatars/${avatarId}`, { auth: true, method: 'DELETE' });
}

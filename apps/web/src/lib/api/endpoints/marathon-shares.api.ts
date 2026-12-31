import { marathonShareCopySchema, marathonShareStatusSchema, sharedMarathonSchema, type PublishMarathonShare } from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

export function getMarathonShareStatus(listId: string): Promise<{ shareId: string | null }> {
  return apiRequestParsed(marathonShareStatusSchema, `/lists/${listId}/share`, { auth: true });
}

export function putMarathonShare(listId: string, input: PublishMarathonShare): Promise<{ shareId: string | null }> {
  return apiRequestParsed(marathonShareStatusSchema, `/lists/${listId}/share`, { auth: true, method: 'PUT', body: input });
}

export async function deleteMarathonShare(listId: string): Promise<void> {
  await apiRequest(`/lists/${listId}/share`, { auth: true, method: 'DELETE' });
}

export function getSharedMarathon(shareId: string) {
  return apiRequestParsed(sharedMarathonSchema, `/marathon-shares/${shareId}`);
}

export function copySharedMarathonToCloud(shareId: string): Promise<{ listId: string }> {
  return apiRequestParsed(marathonShareCopySchema, `/marathon-shares/${shareId}/copy`, { auth: true, method: 'POST' });
}

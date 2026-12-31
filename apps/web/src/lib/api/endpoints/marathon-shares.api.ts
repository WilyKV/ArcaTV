import { marathonShareCopySchema, marathonShareStatusSchema, sharedMarathonSchema, type MarathonShareStatus, type PublishMarathonShare } from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

const shareFields = { images: 'true', progress: 'true' };

export function getMarathonShareStatus(listId: string): Promise<MarathonShareStatus> {
  return apiRequestParsed(marathonShareStatusSchema, `/lists/${listId}/share`, { auth: true, query: shareFields });
}

export function putMarathonShare(listId: string, input: PublishMarathonShare): Promise<MarathonShareStatus> {
  return apiRequestParsed(marathonShareStatusSchema, `/lists/${listId}/share`, { auth: true, method: 'PUT', body: input, query: shareFields });
}

export async function deleteMarathonShare(listId: string): Promise<void> {
  await apiRequest(`/lists/${listId}/share`, { auth: true, method: 'DELETE' });
}

export function getSharedMarathon(shareId: string) {
  return apiRequestParsed(sharedMarathonSchema, `/marathon-shares/${shareId}`, { auth: false, query: shareFields });
}

export function copySharedMarathonToCloud(shareId: string): Promise<{ listId: string }> {
  return apiRequestParsed(marathonShareCopySchema, `/marathon-shares/${shareId}/copy`, { auth: true, method: 'POST' });
}

import {
  listDetailResponseSchema,
  listItemResponseSchema,
  listListsResponseSchema,
  listResponseSchema,
  type AddListItem,
  type CreateList,
  type ListDetailResponse,
  type ListItemResponse,
  type ListListsResponse,
  type ListResponse,
  type RenameList,
} from '@arcatv/shared';

import { apiRequest, apiRequestParsed } from '../client.js';

function buildListBody(input: CreateList | RenameList): Record<string, string | null> {
  const body: Record<string, string | null> = { name: input.name };
  if (input.description !== undefined) {
    body['description'] = input.description;
  }
  if (input.coverImage !== undefined) body['coverImage'] = input.coverImage;
  return body;
}

export async function createList(input: CreateList): Promise<ListResponse> {
  return apiRequestParsed(listResponseSchema, '/lists', {
    auth: true,
    method: 'POST',
    body: buildListBody(input),
  });
}

export async function listLists(includeProgress = false): Promise<ListListsResponse> {
  return apiRequestParsed(listListsResponseSchema, '/lists', {
    auth: true,
    ...(includeProgress ? { query: { progress: 'true', duration: 'true' } } : {}),
  });
}

export async function getList(listId: string): Promise<ListDetailResponse> {
  return apiRequestParsed(listDetailResponseSchema, `/lists/${listId}`, { auth: true });
}

export async function renameList(listId: string, input: RenameList): Promise<ListResponse> {
  return apiRequestParsed(listResponseSchema, `/lists/${listId}`, {
    auth: true,
    method: 'PATCH',
    body: buildListBody(input),
  });
}

export async function deleteList(listId: string): Promise<void> {
  await apiRequest(`/lists/${listId}`, { auth: true, method: 'DELETE' });
}

export async function addListItem(listId: string, input: AddListItem): Promise<ListItemResponse> {
  return apiRequestParsed(listItemResponseSchema, `/lists/${listId}/items`, {
    auth: true,
    method: 'POST',
    body: input,
  });
}

export async function removeListItem(listId: string, itemId: string): Promise<void> {
  await apiRequest(`/lists/${listId}/items/${itemId}`, { auth: true, method: 'DELETE' });
}

export async function reorderListItems(listId: string, orderedItemIds: string[]): Promise<ListDetailResponse> {
  return apiRequestParsed(listDetailResponseSchema, `/lists/${listId}/reorder`, {
    auth: true,
    method: 'POST',
    body: { orderedItemIds },
  });
}

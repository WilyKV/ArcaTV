/**
 * Lists storage facade — Strategy switch between the cloud lists API and the
 * local-first store, mirroring favorites.storage / tracking.storage. The lists
 * hooks import from here; the active strategy comes from storageModeStore.
 */
import type {
  AddListItem,
  CreateList,
  ListDetailResponse,
  ListItemResponse,
  ListListsResponse,
  ListResponse,
  RenameList,
} from '@arcatv/shared';

import { storageModeStore } from '../../storage/storage-mode.js';
import {
  addLocalListItem,
  createLocalList,
  deleteLocalList,
  getLocalList,
  hasLocalListShare,
  listLocalLists,
  removeLocalListItem,
  renameLocalList,
  reorderLocalListItems,
} from '../../storage/local/lists-local-store.js';
import * as cloud from './lists.api.js';
import { deleteMarathonShare } from './marathon-shares.api.js';

const ANONYMOUS_USER_ID = 'anonymous';

function isLocal(): boolean {
  return storageModeStore.get().mode === 'local';
}

function currentUserId(): string {
  return storageModeStore.get().userId ?? ANONYMOUS_USER_ID;
}

export function createList(input: CreateList): Promise<ListResponse> {
  return isLocal() ? createLocalList(currentUserId(), input) : cloud.createList(input);
}

export function listLists(includeProgress = false): Promise<ListListsResponse> {
  if (!includeProgress) return isLocal() ? listLocalLists(currentUserId()) : cloud.listLists();
  return isLocal() ? listLocalLists(currentUserId(), true) : cloud.listLists(true);
}

export function getList(listId: string): Promise<ListDetailResponse> {
  return isLocal() ? getLocalList(currentUserId(), listId) : cloud.getList(listId);
}

export function renameList(listId: string, input: RenameList): Promise<ListResponse> {
  return isLocal() ? renameLocalList(currentUserId(), listId, input) : cloud.renameList(listId, input);
}

export async function deleteList(listId: string): Promise<void> {
  if (!isLocal()) return cloud.deleteList(listId);
  const userId = currentUserId();
  if (hasLocalListShare(userId, listId)) await deleteMarathonShare(listId);
  await deleteLocalList(userId, listId);
}

export function addListItem(listId: string, input: AddListItem): Promise<ListItemResponse> {
  return isLocal() ? addLocalListItem(currentUserId(), listId, input) : cloud.addListItem(listId, input);
}

export function removeListItem(listId: string, itemId: string): Promise<void> {
  return isLocal() ? removeLocalListItem(currentUserId(), listId, itemId) : cloud.removeListItem(listId, itemId);
}

export function reorderListItems(listId: string, orderedItemIds: string[]): Promise<ListDetailResponse> {
  return isLocal()
    ? reorderLocalListItems(currentUserId(), listId, orderedItemIds)
    : cloud.reorderListItems(listId, orderedItemIds);
}

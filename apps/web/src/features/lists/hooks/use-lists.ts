import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';

import type {
  AddListItem,
  CreateList,
  ListDetailResponse,
  ListItemResponse,
  ListListsResponse,
  ListResponse,
  RenameList,
} from '@arcatv/shared';

import {
  addListItem,
  createList,
  deleteList,
  getList,
  listLists,
  removeListItem,
  renameList,
  reorderListItems,
} from '../../../lib/api/endpoints/lists.storage.js';

export function useLists(): UseQueryResult<ListListsResponse> {
  return useQuery({ queryKey: ['lists'], queryFn: listLists });
}

export function useList(listId: string): UseQueryResult<ListDetailResponse> {
  return useQuery({ queryKey: ['lists', listId], queryFn: () => getList(listId) });
}

export function useCreateList(): UseMutationResult<ListResponse, Error, CreateList> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateList) => createList(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useRenameList(listId: string): UseMutationResult<ListResponse, Error, RenameList> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: RenameList) => renameList(listId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
      void queryClient.invalidateQueries({ queryKey: ['lists', listId] });
    },
  });
}

export function useDeleteList(): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (listId: string) => deleteList(listId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useAddListItem(listId: string): UseMutationResult<ListItemResponse, Error, AddListItem> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: AddListItem) => addListItem(listId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists', listId] });
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useRemoveListItem(listId: string): UseMutationResult<void, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (itemId: string) => removeListItem(listId, itemId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists', listId] });
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
    },
  });
}

export function useReorderListItems(listId: string): UseMutationResult<ListDetailResponse, Error, string[]> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (orderedItemIds: string[]) => reorderListItems(listId, orderedItemIds),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists', listId] });
    },
  });
}

/**
 * RED phase — T6c-a (Module C, front, LISTES — couche hooks).
 *
 * Production code under test does not exist yet:
 *   - src/features/lists/hooks/use-lists.ts
 *     (useLists, useList, useCreateList, useRenameList, useDeleteList,
 *      useAddListItem, useRemoveListItem, useReorderListItems)
 *
 * Mocking strategy: mock the `lists.api` module directly via `vi.mock` +
 * `vi.hoisted`, one level below the hooks under test — mirrors
 * tests/features/favorites/use-favorites.spec.tsx.
 *
 * Design imposed by these tests (documented for the developer):
 *   - useLists() — useQuery({ queryKey: ['lists'], queryFn: listLists }).
 *   - useList(listId) — useQuery({ queryKey: ['lists', listId], queryFn: () => getList(listId) }).
 *   - useCreateList() — useMutation(createList); onSuccess invalidates ['lists'].
 *   - useRenameList(listId) — useMutation((input) => renameList(listId, input));
 *     onSuccess invalidates BOTH ['lists'] AND ['lists', listId] (the summary
 *     list AND the detail cache both carry name/description).
 *   - useDeleteList() — useMutation(deleteList); onSuccess invalidates ['lists'].
 *   - useAddListItem(listId) — useMutation((input) => addListItem(listId, input));
 *     onSuccess invalidates BOTH ['lists', listId] AND ['lists'] (itemCount
 *     on the summary row changes too).
 *   - useRemoveListItem(listId) — useMutation((itemId) => removeListItem(listId, itemId));
 *     onSuccess invalidates BOTH ['lists', listId] AND ['lists'].
 *   - useReorderListItems(listId) — useMutation((orderedItemIds: string[]) => reorderListItems(listId, orderedItemIds));
 *     onSuccess invalidates ['lists', listId] only (reordering never changes
 *     itemCount).
 *
 * Lesson carried over from T5a/T6a: mutation state is NEVER read
 * synchronously right after calling `mutate()` — every assertion on mutation
 * state or on `invalidateQueries` goes through `waitFor`. The in-flight
 * `isPending` check uses a manually-controlled deferred promise wrapped in
 * `act(...)`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  AddListItem,
  CreateList,
  ListDetailResponse,
  ListItemResponse,
  ListListsResponse,
  ListResponse,
  RenameList,
} from '@bingelog/shared';

const listsApiMocks = vi.hoisted(() => ({
  listLists: vi.fn<() => Promise<ListListsResponse>>(),
  getList: vi.fn<(listId: string) => Promise<ListDetailResponse>>(),
  createList: vi.fn<(input: CreateList) => Promise<ListResponse>>(),
  renameList: vi.fn<(listId: string, input: RenameList) => Promise<ListResponse>>(),
  deleteList: vi.fn<(listId: string) => Promise<void>>(),
  addListItem: vi.fn<(listId: string, input: AddListItem) => Promise<ListItemResponse>>(),
  removeListItem: vi.fn<(listId: string, itemId: string) => Promise<void>>(),
  reorderListItems: vi.fn<(listId: string, orderedItemIds: string[]) => Promise<ListDetailResponse>>(),
}));

vi.mock('../../../src/lib/api/endpoints/lists.api.js', () => listsApiMocks);

// Imported after the mock above so the hooks resolve the mocked lists.api.
import {
  useAddListItem,
  useCreateList,
  useDeleteList,
  useList,
  useLists,
  useRemoveListItem,
  useReorderListItems,
  useRenameList,
} from '../../../src/features/lists/hooks/use-lists.js';

const LIST_ID = '11111111-1111-4111-8111-111111111111';
const ITEM_ID = '22222222-2222-4222-8222-222222222222';

const sampleList: ListResponse = {
  id: LIST_ID,
  name: 'My Watchlist',
  description: null,
  itemCount: 1,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const sampleItem: ListItemResponse = {
  id: ITEM_ID,
  mediaType: 'show',
  tmdbId: 1399,
  title: 'Game of Thrones',
  posterPath: '/poster.jpg',
  position: 0,
  addedAt: new Date().toISOString(),
};

const sampleDetail: ListDetailResponse = {
  id: LIST_ID,
  name: 'My Watchlist',
  description: null,
  createdAt: sampleList.createdAt,
  updatedAt: sampleList.updatedAt,
  items: [sampleItem],
};

function createWrapper(queryClient: QueryClient): ({ children }: { children: ReactNode }) => JSX.Element {
  return function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

describe('use-lists', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('useLists', () => {
    it('should call listLists and expose the resolved items', async () => {
      listsApiMocks.listLists.mockResolvedValue({ items: [sampleList] });

      const { result } = renderHook(() => useLists(), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.data).toEqual({ items: [sampleList] }));
    });

    it('should expose isPending while the query is in flight', () => {
      listsApiMocks.listLists.mockReturnValue(new Promise(() => {}));

      const { result } = renderHook(() => useLists(), { wrapper: createWrapper(newQueryClient()) });

      expect(result.current.isPending).toBe(true);
    });

    it('should expose isError when the query rejects', async () => {
      listsApiMocks.listLists.mockRejectedValue(new Error('network error'));

      const { result } = renderHook(() => useLists(), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.isError).toBe(true));
    });

    it('should use the ["lists"] query key', async () => {
      listsApiMocks.listLists.mockResolvedValue({ items: [] });
      const queryClient = newQueryClient();

      renderHook(() => useLists(), { wrapper: createWrapper(queryClient) });

      await waitFor(() => {
        expect(queryClient.getQueryCache().find({ queryKey: ['lists'] })).toBeDefined();
      });
    });
  });

  describe('useList', () => {
    it('should call getList with the given listId and expose the resolved detail', async () => {
      listsApiMocks.getList.mockResolvedValue(sampleDetail);

      const { result } = renderHook(() => useList(LIST_ID), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.data).toEqual(sampleDetail));
      expect(listsApiMocks.getList).toHaveBeenCalledWith(LIST_ID);
    });

    it('should expose isPending while the query is in flight', () => {
      listsApiMocks.getList.mockReturnValue(new Promise(() => {}));

      const { result } = renderHook(() => useList(LIST_ID), { wrapper: createWrapper(newQueryClient()) });

      expect(result.current.isPending).toBe(true);
    });

    it('should expose isError when the query rejects', async () => {
      listsApiMocks.getList.mockRejectedValue(new Error('network error'));

      const { result } = renderHook(() => useList(LIST_ID), { wrapper: createWrapper(newQueryClient()) });

      await waitFor(() => expect(result.current.isError).toBe(true));
    });

    it('should use the ["lists", listId] query key', async () => {
      listsApiMocks.getList.mockResolvedValue(sampleDetail);
      const queryClient = newQueryClient();

      renderHook(() => useList(LIST_ID), { wrapper: createWrapper(queryClient) });

      await waitFor(() => {
        expect(queryClient.getQueryCache().find({ queryKey: ['lists', LIST_ID] })).toBeDefined();
      });
    });

    it('should use a distinct cache entry per listId', async () => {
      listsApiMocks.getList.mockResolvedValue(sampleDetail);
      const queryClient = newQueryClient();
      const otherId = '99999999-9999-4999-8999-999999999999';

      renderHook(
        () => {
          useList(LIST_ID);
          useList(otherId);
        },
        { wrapper: createWrapper(queryClient) },
      );

      await waitFor(() => expect(listsApiMocks.getList).toHaveBeenCalledTimes(2));
      expect(listsApiMocks.getList).toHaveBeenCalledWith(LIST_ID);
      expect(listsApiMocks.getList).toHaveBeenCalledWith(otherId);
    });
  });

  describe('useCreateList', () => {
    it('should call createList with the given input when mutate is invoked', async () => {
      listsApiMocks.createList.mockResolvedValue(sampleList);
      const { result } = renderHook(() => useCreateList(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ name: 'My Watchlist' });

      await waitFor(() => expect(listsApiMocks.createList).toHaveBeenCalledWith({ name: 'My Watchlist' }));
    });

    it('should invalidate the ["lists"] query cache on success', async () => {
      listsApiMocks.createList.mockResolvedValue(sampleList);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useCreateList(), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ name: 'My Watchlist' });

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists'] }));
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      listsApiMocks.createList.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useCreateList(), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ name: 'My Watchlist' });

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('should expose isSuccess and the resolved data once the mutation succeeds', async () => {
      listsApiMocks.createList.mockResolvedValue(sampleList);
      const { result } = renderHook(() => useCreateList(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ name: 'My Watchlist' });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toEqual(sampleList);
    });

    it('should expose isPending while the mutation is in flight', async () => {
      let resolveCreate!: (value: ListResponse) => void;
      listsApiMocks.createList.mockReturnValue(
        new Promise<ListResponse>((resolve) => {
          resolveCreate = resolve;
        }),
      );
      const { result } = renderHook(() => useCreateList(), { wrapper: createWrapper(newQueryClient()) });

      act(() => {
        result.current.mutate({ name: 'My Watchlist' });
      });

      await waitFor(() => expect(result.current.isPending).toBe(true));

      act(() => {
        resolveCreate(sampleList);
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });
  });

  describe('useRenameList', () => {
    it('should call renameList with the listId and the given input when mutate is invoked', async () => {
      listsApiMocks.renameList.mockResolvedValue({ ...sampleList, name: 'Renamed' });
      const { result } = renderHook(() => useRenameList(LIST_ID), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate({ name: 'Renamed' });

      await waitFor(() => expect(listsApiMocks.renameList).toHaveBeenCalledWith(LIST_ID, { name: 'Renamed' }));
    });

    it('should invalidate both the ["lists"] and ["lists", listId] query caches on success', async () => {
      listsApiMocks.renameList.mockResolvedValue({ ...sampleList, name: 'Renamed' });
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRenameList(LIST_ID), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ name: 'Renamed' });

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists'] }));
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists', LIST_ID] });
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      listsApiMocks.renameList.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRenameList(LIST_ID), { wrapper: createWrapper(queryClient) });
      result.current.mutate({ name: 'Renamed' });

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });
  });

  describe('useDeleteList', () => {
    it('should call deleteList with the given listId when mutate is invoked', async () => {
      listsApiMocks.deleteList.mockResolvedValue(undefined);
      const { result } = renderHook(() => useDeleteList(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(LIST_ID);

      await waitFor(() => expect(listsApiMocks.deleteList).toHaveBeenCalledWith(LIST_ID));
    });

    it('should invalidate the ["lists"] query cache on success', async () => {
      listsApiMocks.deleteList.mockResolvedValue(undefined);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useDeleteList(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(LIST_ID);

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists'] }));
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      listsApiMocks.deleteList.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useDeleteList(), { wrapper: createWrapper(queryClient) });
      result.current.mutate(LIST_ID);

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it('should expose isSuccess once the mutation succeeds', async () => {
      listsApiMocks.deleteList.mockResolvedValue(undefined);
      const { result } = renderHook(() => useDeleteList(), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(LIST_ID);

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });
  });

  describe('useAddListItem', () => {
    const input: AddListItem = { tmdbId: 1399, mediaType: 'show' };

    it('should call addListItem with the listId and the given input when mutate is invoked', async () => {
      listsApiMocks.addListItem.mockResolvedValue(sampleItem);
      const { result } = renderHook(() => useAddListItem(LIST_ID), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(input);

      await waitFor(() => expect(listsApiMocks.addListItem).toHaveBeenCalledWith(LIST_ID, input));
    });

    it('should invalidate both the ["lists", listId] and ["lists"] query caches on success', async () => {
      listsApiMocks.addListItem.mockResolvedValue(sampleItem);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useAddListItem(LIST_ID), { wrapper: createWrapper(queryClient) });
      result.current.mutate(input);

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists', LIST_ID] }));
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists'] });
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      listsApiMocks.addListItem.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useAddListItem(LIST_ID), { wrapper: createWrapper(queryClient) });
      result.current.mutate(input);

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });
  });

  describe('useRemoveListItem', () => {
    it('should call removeListItem with the listId and the given itemId when mutate is invoked', async () => {
      listsApiMocks.removeListItem.mockResolvedValue(undefined);
      const { result } = renderHook(() => useRemoveListItem(LIST_ID), { wrapper: createWrapper(newQueryClient()) });

      result.current.mutate(ITEM_ID);

      await waitFor(() => expect(listsApiMocks.removeListItem).toHaveBeenCalledWith(LIST_ID, ITEM_ID));
    });

    it('should invalidate both the ["lists", listId] and ["lists"] query caches on success', async () => {
      listsApiMocks.removeListItem.mockResolvedValue(undefined);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRemoveListItem(LIST_ID), { wrapper: createWrapper(queryClient) });
      result.current.mutate(ITEM_ID);

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists', LIST_ID] }));
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists'] });
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      listsApiMocks.removeListItem.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useRemoveListItem(LIST_ID), { wrapper: createWrapper(queryClient) });
      result.current.mutate(ITEM_ID);

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });
  });

  describe('useReorderListItems', () => {
    const orderedItemIds = [ITEM_ID, '33333333-3333-4333-8333-333333333333'];

    it('should call reorderListItems with the listId and the given orderedItemIds when mutate is invoked', async () => {
      listsApiMocks.reorderListItems.mockResolvedValue(sampleDetail);
      const { result } = renderHook(() => useReorderListItems(LIST_ID), {
        wrapper: createWrapper(newQueryClient()),
      });

      result.current.mutate(orderedItemIds);

      await waitFor(() =>
        expect(listsApiMocks.reorderListItems).toHaveBeenCalledWith(LIST_ID, orderedItemIds),
      );
    });

    it('should invalidate only the ["lists", listId] query cache on success', async () => {
      listsApiMocks.reorderListItems.mockResolvedValue(sampleDetail);
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useReorderListItems(LIST_ID), { wrapper: createWrapper(queryClient) });
      result.current.mutate(orderedItemIds);

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['lists', LIST_ID] }));
      expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ['lists'] });
    });

    it('should not invalidate any cache when the mutation fails', async () => {
      listsApiMocks.reorderListItems.mockRejectedValue(new Error('boom'));
      const queryClient = newQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const { result } = renderHook(() => useReorderListItems(LIST_ID), { wrapper: createWrapper(queryClient) });
      result.current.mutate(orderedItemIds);

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(invalidateSpy).not.toHaveBeenCalled();
    });
  });
});

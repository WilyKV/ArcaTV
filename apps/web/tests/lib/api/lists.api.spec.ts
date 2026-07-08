/**
 * RED phase — T6c-a (Module C, front, LISTES — couche endpoints).
 *
 * Production code under test does not exist yet:
 *   - src/lib/api/endpoints/lists.api.ts
 *     (createList, listLists, getList, renameList, deleteList, addListItem,
 *      removeListItem, reorderListItems)
 *
 * Mocking strategy: mock the network layer directly via `mockFetch` (see
 * tests/helpers/fetch.ts), matching the pattern used for
 * tests/lib/api/favorites.api.spec.ts. Assertions read the recorded call log
 * (`callLogFor`) to inspect the built URL's path, method, body and headers,
 * since these functions are expected to be thin wrappers around
 * `apiRequestParsed`/`apiRequest`.
 *
 * `deleteList` and `removeListItem` deliberately do NOT go through
 * `apiRequestParsed`: a successful DELETE returns 204 with no body
 * (`apiRequest` resolves to `undefined` for a 204 response per
 * src/lib/api/client.ts's `performRequest`), so there is no schema to parse —
 * both are expected to resolve to `void`.
 *
 * `createList`/`renameList` bodies must omit the `description` key entirely
 * when the caller does not provide one (never send `description: undefined`
 * — this project runs with `exactOptionalPropertyTypes: true`, see
 * packages/shared/src/contracts/lists.contract.ts's `.strict()` schemas,
 * which would reject an explicit `null`/mismatched-type key anyway).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  AddListItem,
  ListDetailResponse,
  ListItemResponse,
  ListListsResponse,
  ListResponse,
} from '@bingelog/shared';

import {
  addListItem,
  createList,
  deleteList,
  getList,
  listLists,
  removeListItem,
  renameList,
  reorderListItems,
} from '../../../src/lib/api/endpoints/lists.api.js';
import { ApiError } from '../../../src/lib/api/errors.js';
import { tokenStore } from '../../../src/lib/auth/token-store.js';
import { emptyResponse, getRequestHeader, jsonResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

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

const sampleListWithDescription: ListResponse = {
  ...sampleList,
  description: 'Shows to catch up on',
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

const sampleListsResponse: ListListsResponse = { items: [sampleList] };

describe('lists.api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    tokenStore.clear();
  });

  describe('createList', () => {
    it('should call POST /lists', async () => {
      const { callLogFor } = mockFetch({ 'POST /lists': jsonResponse(201, sampleList) });

      await createList({ name: 'My Watchlist' });

      const [call] = callLogFor('POST /lists');
      expect(call).toBeDefined();
      expect(new URL(call!.url).pathname).toContain('/lists');
    });

    it('should send only the name in the body when no description is given', async () => {
      const { callLogFor } = mockFetch({ 'POST /lists': jsonResponse(201, sampleList) });

      await createList({ name: 'My Watchlist' });

      const [call] = callLogFor('POST /lists');
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ name: 'My Watchlist' });
      expect(Object.keys(body)).not.toContain('description');
    });

    it('should include the description in the body when one is given', async () => {
      const { callLogFor } = mockFetch({ 'POST /lists': jsonResponse(201, sampleListWithDescription) });

      await createList({ name: 'My Watchlist', description: 'Shows to catch up on' });

      const [call] = callLogFor('POST /lists');
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ name: 'My Watchlist', description: 'Shows to catch up on' });
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'POST /lists': jsonResponse(201, sampleList) });

      await createList({ name: 'My Watchlist' });

      const [call] = callLogFor('POST /lists');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed list response when the request succeeds', async () => {
      mockFetch({ 'POST /lists': jsonResponse(201, sampleList) });

      const result = await createList({ name: 'My Watchlist' });

      expect(result).toEqual(sampleList);
    });

    it('should throw an ApiError carrying the DUPLICATE_LIST_NAME code on conflict (409)', async () => {
      mockFetch({
        'POST /lists': problemResponse(409, { title: 'Conflict', code: 'DUPLICATE_LIST_NAME' }),
      });

      await expect(createList({ name: 'My Watchlist' })).rejects.toMatchObject({ code: 'DUPLICATE_LIST_NAME' });
    });

    it('should throw an ApiError when the request fails generically', async () => {
      mockFetch({ 'POST /lists': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(createList({ name: 'My Watchlist' })).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('listLists', () => {
    it('should call GET /lists', async () => {
      const { callLogFor } = mockFetch({ 'GET /lists': jsonResponse(200, sampleListsResponse) });

      await listLists();

      const [call] = callLogFor('GET /lists');
      expect(call).toBeDefined();
      expect(new URL(call!.url).pathname).toContain('/lists');
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ 'GET /lists': jsonResponse(200, sampleListsResponse) });

      await listLists();

      const [call] = callLogFor('GET /lists');
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed list of lists when the request succeeds', async () => {
      mockFetch({ 'GET /lists': jsonResponse(200, sampleListsResponse) });

      const result = await listLists();

      expect(result).toEqual(sampleListsResponse);
    });

    it('should return an empty items array when the user has no lists', async () => {
      mockFetch({ 'GET /lists': jsonResponse(200, { items: [] }) });

      const result = await listLists();

      expect(result).toEqual({ items: [] });
    });

    it('should throw an ApiError when the request fails', async () => {
      mockFetch({ 'GET /lists': problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(listLists()).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('getList', () => {
    it('should call GET /lists/:listId with the given listId in the path', async () => {
      const { callLogFor } = mockFetch({ [`GET /lists/${LIST_ID}`]: jsonResponse(200, sampleDetail) });

      await getList(LIST_ID);

      const [call] = callLogFor(`GET /lists/${LIST_ID}`);
      expect(call).toBeDefined();
      expect(new URL(call!.url).pathname).toContain(`/lists/${LIST_ID}`);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ [`GET /lists/${LIST_ID}`]: jsonResponse(200, sampleDetail) });

      await getList(LIST_ID);

      const [call] = callLogFor(`GET /lists/${LIST_ID}`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed list detail (with items) when the request succeeds', async () => {
      mockFetch({ [`GET /lists/${LIST_ID}`]: jsonResponse(200, sampleDetail) });

      const result = await getList(LIST_ID);

      expect(result).toEqual(sampleDetail);
    });

    it('should return an empty items array for a list with no items', async () => {
      mockFetch({
        [`GET /lists/${LIST_ID}`]: jsonResponse(200, { ...sampleDetail, items: [] }),
      });

      const result = await getList(LIST_ID);

      expect(result.items).toEqual([]);
    });

    it('should throw an ApiError carrying the LIST_NOT_FOUND code when the list does not exist (404)', async () => {
      mockFetch({
        [`GET /lists/${LIST_ID}`]: problemResponse(404, { title: 'Not Found', code: 'LIST_NOT_FOUND' }),
      });

      await expect(getList(LIST_ID)).rejects.toMatchObject({ code: 'LIST_NOT_FOUND' });
    });
  });

  describe('renameList', () => {
    it('should call PATCH /lists/:listId with the given listId in the path', async () => {
      const { callLogFor } = mockFetch({
        [`PATCH /lists/${LIST_ID}`]: jsonResponse(200, { ...sampleList, name: 'Renamed' }),
      });

      await renameList(LIST_ID, { name: 'Renamed' });

      const [call] = callLogFor(`PATCH /lists/${LIST_ID}`);
      expect(call).toBeDefined();
      expect(new URL(call!.url).pathname).toContain(`/lists/${LIST_ID}`);
    });

    it('should send only the name in the body when no description is given', async () => {
      const { callLogFor } = mockFetch({
        [`PATCH /lists/${LIST_ID}`]: jsonResponse(200, { ...sampleList, name: 'Renamed' }),
      });

      await renameList(LIST_ID, { name: 'Renamed' });

      const [call] = callLogFor(`PATCH /lists/${LIST_ID}`);
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ name: 'Renamed' });
      expect(Object.keys(body)).not.toContain('description');
    });

    it('should include the description in the body when one is given', async () => {
      const { callLogFor } = mockFetch({ [`PATCH /lists/${LIST_ID}`]: jsonResponse(200, sampleListWithDescription) });

      await renameList(LIST_ID, { name: 'My Watchlist', description: 'Shows to catch up on' });

      const [call] = callLogFor(`PATCH /lists/${LIST_ID}`);
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ name: 'My Watchlist', description: 'Shows to catch up on' });
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ [`PATCH /lists/${LIST_ID}`]: jsonResponse(200, sampleList) });

      await renameList(LIST_ID, { name: 'My Watchlist' });

      const [call] = callLogFor(`PATCH /lists/${LIST_ID}`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed, updated list response when the request succeeds', async () => {
      const updated = { ...sampleList, name: 'Renamed' };
      mockFetch({ [`PATCH /lists/${LIST_ID}`]: jsonResponse(200, updated) });

      const result = await renameList(LIST_ID, { name: 'Renamed' });

      expect(result).toEqual(updated);
    });

    it('should throw an ApiError carrying the DUPLICATE_LIST_NAME code on conflict (409)', async () => {
      mockFetch({
        [`PATCH /lists/${LIST_ID}`]: problemResponse(409, { title: 'Conflict', code: 'DUPLICATE_LIST_NAME' }),
      });

      await expect(renameList(LIST_ID, { name: 'Taken' })).rejects.toMatchObject({ code: 'DUPLICATE_LIST_NAME' });
    });

    it('should throw an ApiError carrying the LIST_NOT_FOUND code when the list does not exist (404)', async () => {
      mockFetch({
        [`PATCH /lists/${LIST_ID}`]: problemResponse(404, { title: 'Not Found', code: 'LIST_NOT_FOUND' }),
      });

      await expect(renameList(LIST_ID, { name: 'Renamed' })).rejects.toMatchObject({ code: 'LIST_NOT_FOUND' });
    });
  });

  describe('deleteList', () => {
    it('should call DELETE /lists/:listId with the given listId in the path', async () => {
      const { callLogFor } = mockFetch({ [`DELETE /lists/${LIST_ID}`]: emptyResponse(204) });

      await deleteList(LIST_ID);

      const [call] = callLogFor(`DELETE /lists/${LIST_ID}`);
      expect(call).toBeDefined();
      expect(new URL(call!.url).pathname).toContain(`/lists/${LIST_ID}`);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ [`DELETE /lists/${LIST_ID}`]: emptyResponse(204) });

      await deleteList(LIST_ID);

      const [call] = callLogFor(`DELETE /lists/${LIST_ID}`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should resolve to undefined (void) when the request succeeds with a 204 and no body', async () => {
      mockFetch({ [`DELETE /lists/${LIST_ID}`]: emptyResponse(204) });

      const result = await deleteList(LIST_ID);

      expect(result).toBeUndefined();
    });

    it('should throw an ApiError carrying the LIST_NOT_FOUND code when the list does not exist (404)', async () => {
      mockFetch({
        [`DELETE /lists/${LIST_ID}`]: problemResponse(404, { title: 'Not Found', code: 'LIST_NOT_FOUND' }),
      });

      await expect(deleteList(LIST_ID)).rejects.toMatchObject({ code: 'LIST_NOT_FOUND' });
    });

    it('should throw an ApiError when the request fails generically', async () => {
      mockFetch({ [`DELETE /lists/${LIST_ID}`]: problemResponse(500, { title: 'Internal Server Error' }) });

      await expect(deleteList(LIST_ID)).rejects.toBeInstanceOf(ApiError);
    });
  });

  describe('addListItem', () => {
    const input: AddListItem = { tmdbId: 1399, mediaType: 'show' };

    it('should call POST /lists/:listId/items with tmdbId and mediaType in the body', async () => {
      const { callLogFor } = mockFetch({ [`POST /lists/${LIST_ID}/items`]: jsonResponse(201, sampleItem) });

      await addListItem(LIST_ID, input);

      const [call] = callLogFor(`POST /lists/${LIST_ID}/items`);
      expect(call).toBeDefined();
      expect(new URL(call!.url).pathname).toContain(`/lists/${LIST_ID}/items`);
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ tmdbId: 1399, mediaType: 'show' });
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ [`POST /lists/${LIST_ID}/items`]: jsonResponse(201, sampleItem) });

      await addListItem(LIST_ID, input);

      const [call] = callLogFor(`POST /lists/${LIST_ID}/items`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed list item response when the request succeeds', async () => {
      mockFetch({ [`POST /lists/${LIST_ID}/items`]: jsonResponse(201, sampleItem) });

      const result = await addListItem(LIST_ID, input);

      expect(result).toEqual(sampleItem);
    });

    it('should throw an ApiError carrying the MEDIA_NOT_FOUND code when the tmdbId does not resolve (404)', async () => {
      mockFetch({
        [`POST /lists/${LIST_ID}/items`]: problemResponse(404, { title: 'Not Found', code: 'MEDIA_NOT_FOUND' }),
      });

      await expect(addListItem(LIST_ID, { tmdbId: 999999, mediaType: 'show' })).rejects.toMatchObject({
        code: 'MEDIA_NOT_FOUND',
      });
    });

    it('should throw an ApiError carrying the LIST_NOT_FOUND code when the list does not exist (404)', async () => {
      mockFetch({
        [`POST /lists/${LIST_ID}/items`]: problemResponse(404, { title: 'Not Found', code: 'LIST_NOT_FOUND' }),
      });

      await expect(addListItem(LIST_ID, input)).rejects.toMatchObject({ code: 'LIST_NOT_FOUND' });
    });
  });

  describe('removeListItem', () => {
    it('should call DELETE /lists/:listId/items/:itemId with both ids in the path', async () => {
      const { callLogFor } = mockFetch({
        [`DELETE /lists/${LIST_ID}/items/${ITEM_ID}`]: emptyResponse(204),
      });

      await removeListItem(LIST_ID, ITEM_ID);

      const [call] = callLogFor(`DELETE /lists/${LIST_ID}/items/${ITEM_ID}`);
      expect(call).toBeDefined();
      expect(new URL(call!.url).pathname).toContain(`/lists/${LIST_ID}/items/${ITEM_ID}`);
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({
        [`DELETE /lists/${LIST_ID}/items/${ITEM_ID}`]: emptyResponse(204),
      });

      await removeListItem(LIST_ID, ITEM_ID);

      const [call] = callLogFor(`DELETE /lists/${LIST_ID}/items/${ITEM_ID}`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should resolve to undefined (void) when the request succeeds with a 204 and no body', async () => {
      mockFetch({ [`DELETE /lists/${LIST_ID}/items/${ITEM_ID}`]: emptyResponse(204) });

      const result = await removeListItem(LIST_ID, ITEM_ID);

      expect(result).toBeUndefined();
    });

    it('should throw an ApiError carrying the LIST_ITEM_NOT_FOUND code when the item does not exist (404)', async () => {
      mockFetch({
        [`DELETE /lists/${LIST_ID}/items/${ITEM_ID}`]: problemResponse(404, {
          title: 'Not Found',
          code: 'LIST_ITEM_NOT_FOUND',
        }),
      });

      await expect(removeListItem(LIST_ID, ITEM_ID)).rejects.toMatchObject({ code: 'LIST_ITEM_NOT_FOUND' });
    });
  });

  describe('reorderListItems', () => {
    const orderedItemIds = [ITEM_ID, '33333333-3333-4333-8333-333333333333'];

    it('should call POST /lists/:listId/reorder with orderedItemIds in the body', async () => {
      const { callLogFor } = mockFetch({ [`POST /lists/${LIST_ID}/reorder`]: jsonResponse(200, sampleDetail) });

      await reorderListItems(LIST_ID, orderedItemIds);

      const [call] = callLogFor(`POST /lists/${LIST_ID}/reorder`);
      expect(call).toBeDefined();
      expect(new URL(call!.url).pathname).toContain(`/lists/${LIST_ID}/reorder`);
      const body = JSON.parse(call!.init?.body as string) as Record<string, unknown>;
      expect(body).toEqual({ orderedItemIds });
    });

    it('should include the Authorization Bearer header using the stored access token', async () => {
      tokenStore.set('test-token-123');
      const { callLogFor } = mockFetch({ [`POST /lists/${LIST_ID}/reorder`]: jsonResponse(200, sampleDetail) });

      await reorderListItems(LIST_ID, orderedItemIds);

      const [call] = callLogFor(`POST /lists/${LIST_ID}/reorder`);
      expect(getRequestHeader(call!.init, 'Authorization')).toBe('Bearer test-token-123');
    });

    it('should return the parsed, reordered list detail when the request succeeds', async () => {
      mockFetch({ [`POST /lists/${LIST_ID}/reorder`]: jsonResponse(200, sampleDetail) });

      const result = await reorderListItems(LIST_ID, orderedItemIds);

      expect(result).toEqual(sampleDetail);
    });

    it('should throw an ApiError when the request fails validation (400)', async () => {
      mockFetch({
        [`POST /lists/${LIST_ID}/reorder`]: problemResponse(400, { title: 'Bad Request', code: 'VALIDATION_ERROR' }),
      });

      await expect(reorderListItems(LIST_ID, orderedItemIds)).rejects.toBeInstanceOf(ApiError);
    });

    it('should throw an ApiError carrying the LIST_NOT_FOUND code when the list does not exist (404)', async () => {
      mockFetch({
        [`POST /lists/${LIST_ID}/reorder`]: problemResponse(404, { title: 'Not Found', code: 'LIST_NOT_FOUND' }),
      });

      await expect(reorderListItems(LIST_ID, orderedItemIds)).rejects.toMatchObject({ code: 'LIST_NOT_FOUND' });
    });
  });
});

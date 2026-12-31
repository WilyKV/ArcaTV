/**
 * Local-first lists strategy — the `'local'` counterpart of lists.api. Named,
 * ORDERED per-user collections in localStorage, namespaced per userId. Items
 * are enriched with the catalog title/posterPath at add time (like favorites),
 * so reads never hit the network.
 *
 * Server semantics mirrored (see apps/api/src/lists/**):
 *   - Case-insensitive unique list name per user → 409 DUPLICATE_LIST_NAME.
 *   - Unknown list / item → 404 LIST_NOT_FOUND / LIST_ITEM_NOT_FOUND.
 *   - addListItem is idempotent per (mediaType, tmdbId, seasonNumber): re-adding returns the
 *     existing item at its ORIGINAL position (ADR-0010).
 *   - reorder is a full replacement of the ordering (positions 0..n-1).
 * Errors are thrown as ApiError so the consuming hooks branch on status/code
 * identically to the cloud path.
 */
import {
  availableMarathonCopyName,
  listCoverImageSchema,
  summarizeMarathonDuration,
  summarizeMarathonProgress,
  type AddListItem,
  type CreateList,
  type ListDetailResponse,
  type ListItemResponse,
  type ListListsResponse,
  type ListResponse,
  type RenameList,
  type SharedMarathon,
} from '@arcatv/shared';

import { ApiError } from '../../api/errors.js';
import { getMovie, getShow } from '../../api/endpoints/catalog.api.js';
import { withLocalListViewing } from './lists-local-viewing.js';

interface LocalList {
  id: string;
  name: string;
  description: string | null;
  coverImage?: string | null | undefined;
  createdAt: string;
  updatedAt: string;
  items: ListItemResponse[];
  copiedFromShareId?: string;
  hasPublishedShare?: boolean;
}

const STORAGE_PREFIX = 'arcatv:lists:';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

function readAll(userId: string): LocalList[] {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalList[]) : [];
  } catch {
    return [];
  }
}

function writeAll(userId: string, lists: LocalList[]): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(lists));
}

function listNotFound(): ApiError {
  return new ApiError({ type: 'about:blank', title: 'Not Found', status: 404, code: 'LIST_NOT_FOUND' });
}

function listItemNotFound(): ApiError {
  return new ApiError({ type: 'about:blank', title: 'Not Found', status: 404, code: 'LIST_ITEM_NOT_FOUND' });
}

function duplicateName(): ApiError {
  return new ApiError({ type: 'about:blank', title: 'Conflict', status: 409, code: 'DUPLICATE_LIST_NAME' });
}

function nameTakenBy(lists: LocalList[], name: string, exceptId?: string): boolean {
  const normalized = name.trim().toLowerCase();
  return lists.some((list) => list.id !== exceptId && list.name.trim().toLowerCase() === normalized);
}

function toSummary(list: LocalList): ListResponse {
  const coverImage = listCoverImageSchema.safeParse(list.coverImage).data;
  return {
    id: list.id,
    name: list.name,
    description: list.description,
    ...(coverImage === undefined ? {} : { coverImage }),
    itemCount: list.items.length,
    createdAt: list.createdAt,
    updatedAt: list.updatedAt,
  };
}

function toDetail(list: LocalList): ListDetailResponse {
  const coverImage = listCoverImageSchema.safeParse(list.coverImage).data;
  return {
    id: list.id,
    name: list.name,
    description: list.description,
    ...(coverImage === undefined ? {} : { coverImage }),
    createdAt: list.createdAt,
    updatedAt: list.updatedAt,
    items: [...list.items].sort((a, b) => a.position - b.position),
  };
}

function requireList(lists: LocalList[], listId: string): LocalList {
  const list = lists.find((l) => l.id === listId);
  if (list === undefined) throw listNotFound();
  return list;
}

export async function listLocalLists(userId: string, includeProgress = false): Promise<ListListsResponse> {
  const lists = readAll(userId);
  if (!includeProgress) return { items: lists.map(toSummary) };

  const viewedItems = await withLocalListViewing(userId, lists.flatMap((list) => list.items));
  let start = 0;
  const items = lists.map((list) => {
    const end = start + list.items.length;
    const viewing = viewedItems.slice(start, end).map((item) => item.viewing);
    start = end;
    return { ...toSummary(list), progress: summarizeMarathonProgress(viewing), duration: summarizeMarathonDuration(viewing) };
  });
  return { items };
}

export function hasLocalListShare(userId: string, listId: string): boolean {
  return requireList(readAll(userId), listId).hasPublishedShare === true;
}

export function markLocalListShare(userId: string, listId: string, published: boolean): void {
  const lists = readAll(userId);
  if (!lists.some((list) => list.id === listId)) return;
  writeAll(userId, lists.map((list) => list.id === listId ? { ...list, hasPublishedShare: published } : list));
}

export function copyLocalSharedMarathon(userId: string, shareId: string, snapshot: SharedMarathon): { listId: string } {
  const lists = readAll(userId);
  const existing = lists.find((list) => list.copiedFromShareId === shareId);
  if (existing) return { listId: existing.id };

  const now = new Date().toISOString();
  const list: LocalList = {
    id: crypto.randomUUID(),
    name: availableMarathonCopyName(snapshot.name, lists.map((item) => item.name)),
    description: snapshot.description,
    ...(snapshot.coverImage !== undefined ? { coverImage: snapshot.coverImage } : {}),
    createdAt: now,
    updatedAt: now,
    copiedFromShareId: shareId,
    items: snapshot.items.map((item, position) => ({
      ...item, id: crypto.randomUUID(), position, addedAt: now, posterPath: item.posterPath ?? null,
    })),
  };
  writeAll(userId, [...lists, list]);
  return { listId: list.id };
}

export async function getLocalList(userId: string, listId: string): Promise<ListDetailResponse> {
  const list = toDetail(requireList(readAll(userId), listId));
  return { ...list, items: await withLocalListViewing(userId, list.items) };
}

// eslint-disable-next-line @typescript-eslint/require-await -- async so the duplicate-name throw surfaces as a rejected promise
export async function createLocalList(userId: string, input: CreateList): Promise<ListResponse> {
  const lists = readAll(userId);
  if (nameTakenBy(lists, input.name)) throw duplicateName();
  const now = new Date().toISOString();
  const list: LocalList = {
    id: crypto.randomUUID(),
    name: input.name,
    description: input.description ?? null,
    coverImage: input.coverImage,
    createdAt: now,
    updatedAt: now,
    items: [],
  };
  writeAll(userId, [...lists, list]);
  return toSummary(list);
}

// eslint-disable-next-line @typescript-eslint/require-await -- async so not-found / duplicate-name throws surface as rejected promises
export async function renameLocalList(userId: string, listId: string, input: RenameList): Promise<ListResponse> {
  const lists = readAll(userId);
  const list = requireList(lists, listId);
  if (nameTakenBy(lists, input.name, listId)) throw duplicateName();
  const updated: LocalList = {
    ...list,
    name: input.name,
    description: input.description ?? null,
    ...(input.coverImage !== undefined ? { coverImage: input.coverImage } : {}),
    updatedAt: new Date().toISOString(),
  };
  writeAll(userId, lists.map((l) => (l.id === listId ? updated : l)));
  return toSummary(updated);
}

// eslint-disable-next-line @typescript-eslint/require-await -- async so requireList's throw surfaces as a rejected promise
export async function deleteLocalList(userId: string, listId: string): Promise<void> {
  const lists = readAll(userId);
  requireList(lists, listId);
  writeAll(userId, lists.filter((l) => l.id !== listId));
}

async function resolveTitleAndPoster(input: AddListItem): Promise<{ title: string; posterPath: string | null }> {
  if (input.mediaType === 'show') {
    const { show, seasons } = await getShow(input.tmdbId);
    if (input.seasonNumber === undefined) return { title: show.title, posterPath: show.posterPath };
    const season = seasons.find((entry) => entry.season.seasonNumber === input.seasonNumber)?.season;
    if (!season) throw new ApiError({ type: 'about:blank', title: 'Season not found', status: 404, code: 'MEDIA_NOT_FOUND' });
    return { title: show.title, posterPath: season.posterPath ?? show.posterPath };
  }
  if (input.seasonNumber !== undefined) {
    throw new ApiError({ type: 'about:blank', title: 'A season requires a series', status: 400, code: 'LIST_SEASON_REQUIRES_SHOW' });
  }
  const { movie } = await getMovie(input.tmdbId);
  return { title: movie.title, posterPath: movie.posterPath };
}

export async function addLocalListItem(
  userId: string,
  listId: string,
  input: AddListItem,
): Promise<ListItemResponse> {
  const initial = requireList(readAll(userId), listId);
  const matches = (item: ListItemResponse): boolean =>
    item.mediaType === input.mediaType && item.tmdbId === input.tmdbId && item.seasonNumber === input.seasonNumber;
  const existing = initial.items.find(matches);
  if (existing !== undefined) return existing;

  const { title, posterPath } = await resolveTitleAndPoster(input);
  const lists = readAll(userId);
  const list = requireList(lists, listId);
  const addedWhileResolving = list.items.find(matches);
  if (addedWhileResolving !== undefined) return addedWhileResolving;

  const nextPosition = list.items.reduce((max, item) => Math.max(max, item.position + 1), 0);
  const item: ListItemResponse = {
    id: crypto.randomUUID(),
    mediaType: input.mediaType,
    tmdbId: input.tmdbId,
    title,
    ...(input.frenchTitle !== undefined ? { frenchTitle: input.frenchTitle } : {}),
    ...(input.seasonNumber !== undefined ? { seasonNumber: input.seasonNumber } : {}),
    posterPath,
    position: nextPosition,
    addedAt: new Date().toISOString(),
  };
  const updated: LocalList = { ...list, items: [...list.items, item], updatedAt: new Date().toISOString() };
  writeAll(userId, lists.map((l) => (l.id === listId ? updated : l)));
  return item;
}

// eslint-disable-next-line @typescript-eslint/require-await -- async so not-found throws surface as rejected promises
export async function removeLocalListItem(userId: string, listId: string, itemId: string): Promise<void> {
  const lists = readAll(userId);
  const list = requireList(lists, listId);
  if (!list.items.some((item) => item.id === itemId)) throw listItemNotFound();
  const updated: LocalList = {
    ...list,
    items: list.items.filter((item) => item.id !== itemId),
    updatedAt: new Date().toISOString(),
  };
  writeAll(userId, lists.map((l) => (l.id === listId ? updated : l)));
}

// eslint-disable-next-line @typescript-eslint/require-await -- async so requireList's throw surfaces as a rejected promise
export async function reorderLocalListItems(
  userId: string,
  listId: string,
  orderedItemIds: readonly string[],
): Promise<ListDetailResponse> {
  const lists = readAll(userId);
  const list = requireList(lists, listId);

  const positionById = new Map(orderedItemIds.map((id, index) => [id, index]));
  const fallbackBase = orderedItemIds.length;
  const reordered = list.items
    .map((item, index) => ({
      item: { ...item, position: positionById.get(item.id) ?? fallbackBase + index },
    }))
    .map(({ item }) => item)
    .sort((a, b) => a.position - b.position);

  const updated: LocalList = { ...list, items: reordered, updatedAt: new Date().toISOString() };
  writeAll(userId, lists.map((l) => (l.id === listId ? updated : l)));
  return toDetail(updated);
}

/**
 * Raw persistence for the local-first tracking strategy: the user's tracked
 * items and their per-episode watch history, in localStorage, namespaced per
 * userId so a shared browser never mixes two accounts' libraries.
 *
 * This module only stores and retrieves the user's own marks — it holds NO
 * catalog data (titles, runtimes, air dates). The read models (progress, stats,
 * seasons view, upcoming, ...) are computed one layer up in tracking.storage by
 * merging these marks with catalog aggregates fetched from the server-proxied
 * TMDB endpoints. Episode watches are keyed by the deterministic composite id
 * from episode-id.ts, which encodes the show's TMDB id + season + episode.
 */
import type { TrackStatus } from '@arcatv/shared';

export interface LocalTrackedItem {
  id: string;
  ignoredSeasons?: number[];
  mediaType: 'show' | 'movie';
  tmdbId: number;
  status: TrackStatus;
  createdAt: string;
  updatedAt: string;
}

export interface LocalEpisodeWatch {
  episodeId: string;
  watchedAt: string;
}

const ITEMS_PREFIX = 'arcatv:tracking:items:';
const WATCHES_PREFIX = 'arcatv:tracking:watches:';

function read<T>(key: string): T[] {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function write<T>(key: string, items: T[]): void {
  localStorage.setItem(key, JSON.stringify(items));
}

function itemsKey(userId: string): string {
  return `${ITEMS_PREFIX}${userId}`;
}

function watchesKey(userId: string): string {
  return `${WATCHES_PREFIX}${userId}`;
}

// --- Tracked items -------------------------------------------------------

export function listItems(userId: string): LocalTrackedItem[] {
  return read<LocalTrackedItem>(itemsKey(userId));
}

export function findItemById(userId: string, id: string): LocalTrackedItem | null {
  return listItems(userId).find((item) => item.id === id) ?? null;
}

export function findItemByTmdb(
  userId: string,
  mediaType: 'show' | 'movie',
  tmdbId: number,
): LocalTrackedItem | null {
  return listItems(userId).find((item) => item.mediaType === mediaType && item.tmdbId === tmdbId) ?? null;
}

export interface AddLocalTrackedItemInput {
  mediaType: 'show' | 'movie';
  tmdbId: number;
  status: TrackStatus;
  now: string;
}

/** Idempotent per (mediaType, tmdbId): returns the existing item unchanged if present. */
export function addItem(userId: string, input: AddLocalTrackedItemInput): LocalTrackedItem {
  const items = listItems(userId);
  const existing = items.find((item) => item.mediaType === input.mediaType && item.tmdbId === input.tmdbId);
  if (existing !== undefined) return existing;

  const created: LocalTrackedItem = {
    id: crypto.randomUUID(),
    mediaType: input.mediaType,
    tmdbId: input.tmdbId,
    status: input.status,
    createdAt: input.now,
    updatedAt: input.now,
  };
  write(itemsKey(userId), [...items, created]);
  return created;
}

export function setSeasonIgnored(userId: string, id: string, season: number, ignored: boolean): void {
  const items = listItems(userId);
  const item = items.find((entry) => entry.id === id && entry.mediaType === 'show');
  if (!item) throw new Error('Tracked show not found');
  const seasons = new Set(item.ignoredSeasons);
  if (ignored) seasons.add(season);
  else seasons.delete(season);
  item.ignoredSeasons = [...seasons];
  item.updatedAt = new Date().toISOString();
  write(itemsKey(userId), items);
}

/** Updates the persisted status + updatedAt. Returns null if the item is unknown. */
export function updateItemStatus(
  userId: string,
  id: string,
  status: TrackStatus,
  now: string,
): LocalTrackedItem | null {
  const items = listItems(userId);
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return null;
  const current = items[index];
  if (current === undefined) return null;
  const updated: LocalTrackedItem = { ...current, status, updatedAt: now };
  const next = [...items];
  next[index] = updated;
  write(itemsKey(userId), next);
  return updated;
}

/** Removes a tracked item. Returns true if it existed. */
export function deleteItem(userId: string, id: string): boolean {
  const items = listItems(userId);
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) return false;
  write(itemsKey(userId), next);
  return true;
}

// --- Episode watches -----------------------------------------------------

export function listWatches(userId: string): LocalEpisodeWatch[] {
  return read<LocalEpisodeWatch>(watchesKey(userId));
}

export function watchedEpisodeIdSet(userId: string): ReadonlySet<string> {
  return new Set(listWatches(userId).map((watch) => watch.episodeId));
}

/** Idempotent upsert: re-marking an already-watched episode refreshes its watchedAt. */
export function markWatched(userId: string, episodeId: string, watchedAt: string): LocalEpisodeWatch {
  const watches = listWatches(userId);
  const filtered = watches.filter((watch) => watch.episodeId !== episodeId);
  const record: LocalEpisodeWatch = { episodeId, watchedAt };
  write(watchesKey(userId), [...filtered, record]);
  return record;
}

export function unmarkWatched(userId: string, episodeId: string): void {
  const remaining = listWatches(userId).filter((watch) => watch.episodeId !== episodeId);
  write(watchesKey(userId), remaining);
}

/** Adds every id not already watched; returns how many were newly marked. */
export function markManyWatched(userId: string, episodeIds: readonly string[], watchedAt: string): number {
  const watches = listWatches(userId);
  const known = new Set(watches.map((watch) => watch.episodeId));
  const toAdd = episodeIds.filter((id) => !known.has(id));
  if (toAdd.length === 0) return 0;
  const added: LocalEpisodeWatch[] = toAdd.map((episodeId) => ({ episodeId, watchedAt }));
  write(watchesKey(userId), [...watches, ...added]);
  return toAdd.length;
}

/** Removes every given id that was watched; returns how many rows were removed. */
export function deleteManyWatched(userId: string, episodeIds: readonly string[]): number {
  const watches = listWatches(userId);
  const toRemove = new Set(episodeIds);
  const remaining = watches.filter((watch) => !toRemove.has(watch.episodeId));
  const removed = watches.length - remaining.length;
  if (removed > 0) write(watchesKey(userId), remaining);
  return removed;
}

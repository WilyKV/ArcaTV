import { blindTestHistoryEntrySchema, type BlindTestHistoryEntry } from '@arcatv/shared';

/**
 * Local-first history of finished blind-test games, kept per user in
 * localStorage (the feature has no cloud counterpart — it's a game, not tracked
 * data). Entries are validated on read so a corrupt/old payload degrades to an
 * empty list rather than crashing the results screen, and the list is capped to
 * the most recent runs so it can't grow unbounded.
 */
const STORAGE_PREFIX = 'arcatv:blindtest-history:';
const MAX_ENTRIES = 50;

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function readBlindTestHistory(userId: string): BlindTestHistoryEntry[] {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      const result = blindTestHistoryEntrySchema.safeParse(item);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}

/** Prepends a new entry (most recent first), capped to MAX_ENTRIES. Returns the new list. */
export function addBlindTestHistory(userId: string, entry: BlindTestHistoryEntry): BlindTestHistoryEntry[] {
  const next = [entry, ...readBlindTestHistory(userId)].slice(0, MAX_ENTRIES);
  localStorage.setItem(storageKey(userId), JSON.stringify(next));
  return next;
}

export function clearBlindTestHistory(userId: string): void {
  localStorage.removeItem(storageKey(userId));
}

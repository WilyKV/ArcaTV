/**
 * Local-First backup: a lossless, re-importable snapshot of everything a free
 * user owns on-device. Because that data lives ONLY in this browser, the export
 * IS the user's backup — restorable here or on another device.
 *
 * The backup serializes the RAW per-store arrays (not the derived read-models),
 * so nothing is lost — in particular each episode watch keeps its own
 * `watchedAt`. Restore is an idempotent UNION keyed by each store's natural id:
 * re-importing never duplicates, and importing into a non-empty library merges
 * rather than clobbering (existing entries always win).
 *
 * Keys are duplicated from the individual *-local-store modules on purpose (they
 * keep their prefixes private); the round-trip test in
 * tests/lib/storage/backup-local.spec.ts writes through the real stores and
 * reads back through this module, so any prefix drift fails loudly.
 */
export const BACKUP_FORMAT = 'arcatv-backup';
export const BACKUP_VERSION = 1;

const STORE_PREFIXES = {
  'tracking:items': 'arcatv:tracking:items:',
  'tracking:watches': 'arcatv:tracking:watches:',
  ratings: 'arcatv:ratings:',
  lists: 'arcatv:lists:',
  favorites: 'arcatv:favorites:',
} as const;

type StoreKey = keyof typeof STORE_PREFIXES;
const STORE_KEYS = Object.keys(STORE_PREFIXES) as StoreKey[];

export interface ArcatvBackup {
  readonly format: typeof BACKUP_FORMAT;
  readonly version: number;
  readonly exportedAt: string;
  readonly stores: Record<StoreKey, unknown[]>;
}

export interface RestoreResult {
  readonly added: Record<StoreKey, number>;
  readonly total: number;
}

function storageKey(store: StoreKey, userId: string): string {
  return `${STORE_PREFIXES[store]}${userId}`;
}

function readArray(key: string): unknown[] {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Natural de-dup key for a stored entry, or null when it's malformed (skipped). */
function naturalKey(store: StoreKey, entry: unknown): string | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const record = entry as Record<string, unknown>;
  switch (store) {
    case 'tracking:items':
    case 'favorites':
      return typeof record['mediaType'] === 'string' && typeof record['tmdbId'] === 'number'
        ? `${record['mediaType']}:${String(record['tmdbId'])}`
        : null;
    case 'tracking:watches':
      return typeof record['episodeId'] === 'string' ? record['episodeId'] : null;
    case 'lists':
      return typeof record['id'] === 'string' ? record['id'] : null;
    case 'ratings': {
      const target = record['target'];
      if (typeof target === 'object' && target !== null) {
        const t = target as Record<string, unknown>;
        if (typeof t['targetType'] === 'string' && typeof t['tmdbId'] === 'number') {
          return `${t['targetType']}:${String(t['tmdbId'])}`;
        }
      }
      return null;
    }
    default:
      return null;
  }
}

/** Serializes every on-device store for `userId` into a versioned, lossless snapshot. */
export function exportLocalBackup(userId: string, now: string): ArcatvBackup {
  const stores = {} as Record<StoreKey, unknown[]>;
  for (const store of STORE_KEYS) {
    stores[store] = readArray(storageKey(store, userId));
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now, stores };
}

export class InvalidBackupError extends Error {
  constructor(message = 'This file is not a valid ArcaTV backup.') {
    super(message);
    this.name = 'InvalidBackupError';
  }
}

function assertBackup(data: unknown): asserts data is ArcatvBackup {
  if (typeof data !== 'object' || data === null) throw new InvalidBackupError();
  const record = data as Record<string, unknown>;
  if (record['format'] !== BACKUP_FORMAT) throw new InvalidBackupError();
  if (typeof record['stores'] !== 'object' || record['stores'] === null) throw new InvalidBackupError();
}

/**
 * Restores a backup by merging each store as an idempotent union (existing
 * entries win, malformed rows skipped). Returns how many NEW entries were added
 * per store. Throws InvalidBackupError on an unrecognized file.
 */
export function importLocalBackup(userId: string, data: unknown): RestoreResult {
  assertBackup(data);
  const incoming = data.stores as Record<string, unknown>;
  const added = {} as Record<StoreKey, number>;

  for (const store of STORE_KEYS) {
    const importedRaw = incoming[store];
    const imported = Array.isArray(importedRaw) ? importedRaw : [];
    const key = storageKey(store, userId);
    const current = readArray(key);

    const seen = new Set<string>();
    for (const entry of current) {
      const k = naturalKey(store, entry);
      if (k !== null) seen.add(k);
    }

    const merged = [...current];
    let count = 0;
    for (const entry of imported) {
      const k = naturalKey(store, entry);
      if (k === null || seen.has(k)) continue;
      seen.add(k);
      merged.push(entry);
      count += 1;
    }

    if (count > 0) localStorage.setItem(key, JSON.stringify(merged));
    added[store] = count;
  }

  const total = STORE_KEYS.reduce((sum, store) => sum + added[store], 0);
  return { added, total };
}

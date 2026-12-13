/**
 * Tracks which badge ids the user has already been congratulated for, so the
 * celebration popup only fires for NEWLY earned badges (never retroactively for
 * badges already held). Stored per user in localStorage. `hasSeed` distinguishes
 * "never initialized" (seed silently, don't celebrate existing badges) from
 * "initialized" (celebrate anything new).
 */
const STORAGE_PREFIX = 'arcatv:badges-seen:';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function hasBadgeSeed(userId: string): boolean {
  return localStorage.getItem(storageKey(userId)) !== null;
}

export function readSeenBadges(userId: string): string[] {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function writeSeenBadges(userId: string, ids: readonly string[]): void {
  localStorage.setItem(storageKey(userId), JSON.stringify([...ids]));
}

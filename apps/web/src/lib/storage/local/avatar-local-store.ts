/**
 * Persists the user's buildable-avatar choice on-device (localStorage), keyed
 * per userId. The avatar is a client-side cosmetic preference, so it lives
 * locally for both storage modes (there is no server avatar field); it simply
 * follows the user on this device. Malformed/missing data falls back to the
 * default avatar rather than throwing.
 */
import { DEFAULT_AVATAR, type AvatarConfig } from '../../../features/gamification/avatar-config.js';

const STORAGE_PREFIX = 'arcatv:avatar:';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function readAvatar(userId: string): AvatarConfig {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return DEFAULT_AVATAR;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      if (typeof record['src'] === 'string' && record['src'].length > 0) {
        return { src: record['src'] };
      }
    }
  } catch {
    // fall through to default (also covers legacy avatar configs)
  }
  return DEFAULT_AVATAR;
}

export function writeAvatar(userId: string, config: AvatarConfig): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(config));
}

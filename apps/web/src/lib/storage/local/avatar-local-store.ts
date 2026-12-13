/**
 * Persists the user's character-avatar choice on-device (localStorage), keyed
 * per userId. The avatar is a client-side cosmetic preference, so it lives
 * locally for both storage modes (there is no server avatar field); it simply
 * follows the user on this device. Malformed/missing data — including the
 * previous image-based config shape (`{ src }`) — falls back to a valid default
 * via `sanitizeAvatarConfig` rather than throwing.
 */
import { DEFAULT_AVATAR, sanitizeAvatarConfig, type AvatarConfig } from '../../../features/gamification/avatar-config.js';

const STORAGE_PREFIX = 'arcatv:avatar:';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function readAvatar(userId: string): AvatarConfig {
  const raw = localStorage.getItem(storageKey(userId));
  if (raw === null) return DEFAULT_AVATAR;
  try {
    return sanitizeAvatarConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_AVATAR;
  }
}

export function writeAvatar(userId: string, config: AvatarConfig): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(config));
}

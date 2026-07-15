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
      const background = typeof record['background'] === 'string' ? record['background'] : DEFAULT_AVATAR.background;
      const face = typeof record['face'] === 'string' ? record['face'] : DEFAULT_AVATAR.face;
      return { background, face };
    }
  } catch {
    // fall through to default
  }
  return DEFAULT_AVATAR;
}

export function writeAvatar(userId: string, config: AvatarConfig): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(config));
}

import { useCallback, useState } from 'react';

import { useAuth } from '../../../context/AuthContext.js';
import { readAvatar, writeAvatar } from '../../../lib/storage/local/avatar-local-store.js';
import { DEFAULT_AVATAR, type AvatarConfig } from '../avatar-config.js';

const ANONYMOUS = 'anonymous';

/**
 * Reads/writes the user's buildable-avatar choice (localStorage, per user).
 * Cosmetic client-side preference — no server round-trip.
 */
export function useAvatar(): { config: AvatarConfig; setConfig: (next: AvatarConfig) => void } {
  const { user } = useAuth();
  const userId = user?.id ?? ANONYMOUS;
  const [config, setConfigState] = useState<AvatarConfig>(() =>
    typeof window === 'undefined' ? DEFAULT_AVATAR : readAvatar(userId),
  );

  const setConfig = useCallback(
    (next: AvatarConfig) => {
      setConfigState(next);
      writeAvatar(userId, next);
    },
    [userId],
  );

  return { config, setConfig };
}

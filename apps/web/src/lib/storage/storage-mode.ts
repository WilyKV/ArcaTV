/**
 * In-memory storage-mode store, the frontend counterpart of the server-derived
 * `cloudEnabled` flag on GET /auth/me (see CloudAccessPolicy on the API side).
 *
 * ArcaTV is "local first": a standard, free user keeps their tracking data in
 * their own browser (`'local'`), while an authorized user — today an admin,
 * tomorrow a paying subscriber — has everything persisted server-side in the
 * database (`'cloud'`). This store is the single switch the domain storage
 * facades (e.g. favorites.storage.ts) read to decide which strategy to use.
 *
 * Mirrors the tokenStore singleton pattern (src/lib/auth/token-store.ts): it is
 * set once by AuthContext when the session bootstraps (from `me.cloudEnabled`)
 * and cleared on logout. `userId` is kept alongside the mode so the local
 * strategy can namespace persisted data per account — a shared browser must
 * never leak one user's local library into another's.
 *
 * The default is deliberately `'local'` with a null userId: until an
 * authenticated `cloudEnabled` user is known, nothing is ever written to the
 * cloud implicitly.
 */
export type StorageMode = 'cloud' | 'local';

export interface StorageModeState {
  readonly mode: StorageMode;
  readonly userId: string | null;
}

function createStorageModeStore(): {
  get(): StorageModeState;
  set(mode: StorageMode, userId: string | null): void;
  clear(): void;
  subscribe(callback: () => void): () => void;
} {
  let state: StorageModeState = { mode: 'local', userId: null };
  const subscribers = new Set<() => void>();

  function notify(): void {
    for (const callback of subscribers) {
      callback();
    }
  }

  return {
    get(): StorageModeState {
      return state;
    },
    set(mode: StorageMode, userId: string | null): void {
      state = { mode, userId };
      notify();
    },
    clear(): void {
      state = { mode: 'local', userId: null };
      notify();
    },
    subscribe(callback: () => void): () => void {
      subscribers.add(callback);
      return () => {
        subscribers.delete(callback);
      };
    },
  };
}

export const storageModeStore = createStorageModeStore();

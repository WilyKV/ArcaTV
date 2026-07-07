/**
 * In-memory access token store, shared by the API client (to attach the
 * Authorization header and to update the token after a silent refresh) and
 * by the auth UI (to react to login/logout without a page reload). The
 * refresh token itself never lives here — it only ever travels as an
 * httpOnly cookie.
 */
function createTokenStore(): {
  get(): string | null;
  set(token: string | null): void;
  clear(): void;
  subscribe(callback: () => void): () => void;
} {
  let token: string | null = null;
  const subscribers = new Set<() => void>();

  function notify(): void {
    for (const callback of subscribers) {
      callback();
    }
  }

  return {
    get(): string | null {
      return token;
    },
    set(next: string | null): void {
      token = next;
      notify();
    },
    clear(): void {
      token = null;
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

export const tokenStore = createTokenStore();

import type { QueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type JSX, type ReactNode } from 'react';

import type { MeResponse, RegisterRequest } from '@arcatv/shared';

import * as authApi from '../lib/api/endpoints/auth.api.js';
import { registerUnauthorizedHandler } from '../lib/api/client.js';
import { tokenStore } from '../lib/auth/token-store.js';
import { storageModeStore } from '../lib/storage/storage-mode.js';

/**
 * Sync the Local-First storage strategy with the resolved session: a
 * server-authorized (`cloudEnabled`) user persists to the cloud, everyone else
 * stays local-first in their own browser. Kept next to every setUser(me) call
 * so the two never drift.
 */
function syncStorageMode(me: MeResponse): void {
  storageModeStore.set(me.cloudEnabled ? 'cloud' : 'local', me.id);
}

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  readonly status: AuthStatus;
  readonly user: MeResponse | null;
  login(email: string, password: string, totp?: string): Promise<void>;
  register(input: RegisterRequest): Promise<void>;
  logout(this: void): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export interface AuthProviderProps {
  readonly children: ReactNode;
  readonly queryClient?: QueryClient;
}

async function bootstrapSession(): Promise<MeResponse | null> {
  const { accessToken } = await authApi.refresh();
  tokenStore.set(accessToken);
  return authApi.getMe();
}

export function AuthProvider({ children, queryClient }: AuthProviderProps): JSX.Element {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<MeResponse | null>(null);
  // Holds the single in-flight bootstrap promise across effect invocations.
  const bootstrapRef = useRef<Promise<MeResponse | null> | null>(null);

  useEffect(() => {
    let active = true;

    // React.StrictMode double-invokes effects in dev (mount -> cleanup -> mount).
    // bootstrapSession() calls refresh() then getMe(), and the refresh token is
    // rotated server-side on use: firing it twice would revoke the session on the
    // second (reused) token. The ref ensures refresh()/getMe() run exactly once
    // across the double-invocation, while `active` still guards against applying
    // state from an invocation whose cleanup already ran (including a real unmount).
    bootstrapRef.current ??= bootstrapSession();

    bootstrapRef.current
      .then((me) => {
        if (!active) return;
        setUser(me);
        if (me !== null) syncStorageMode(me);
        setStatus('authenticated');
      })
      .catch(() => {
        if (!active) return;
        tokenStore.clear();
        storageModeStore.clear();
        setUser(null);
        setStatus('unauthenticated');
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      tokenStore.clear();
      storageModeStore.clear();
      setUser(null);
      setStatus('unauthenticated');
      queryClient?.clear();
    });
  }, [queryClient]);

  const login = useCallback(async (email: string, password: string, totp?: string): Promise<void> => {
    try {
      const { accessToken } = await authApi.login({ email, password, ...(totp !== undefined ? { totp } : {}) });
      tokenStore.set(accessToken);
      const me = await authApi.getMe();
      setUser(me);
      syncStorageMode(me);
      setStatus('authenticated');
    } catch (error) {
      tokenStore.clear();
      storageModeStore.clear();
      setUser(null);
      setStatus('unauthenticated');
      throw error;
    }
  }, []);

  const register = useCallback(async (input: RegisterRequest): Promise<void> => {
    await authApi.register(input);
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await authApi.logout();
    } catch {
      // Best-effort: the session is cleared locally regardless of network errors.
    } finally {
      tokenStore.clear();
      storageModeStore.clear();
      queryClient?.clear();
      setUser(null);
      setStatus('unauthenticated');
    }
  }, [queryClient]);

  const value: AuthContextValue = { status, user, login, register, logout };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

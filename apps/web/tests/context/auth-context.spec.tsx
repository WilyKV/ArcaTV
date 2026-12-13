/**
 * RED phase — T1b (Module C, front, auth).
 *
 * Production code under test does not exist yet:
 *   - src/context/AuthContext.tsx  (AuthProvider, useAuth)
 *
 * These tests mock `auth.api` (T1a) and the low-level `registerUnauthorizedHandler`
 * from the API client (T1a) so we exercise AuthProvider's own orchestration logic in
 * isolation. `tokenStore` (T1a) is used for real — it's a trivial in-memory singleton,
 * so asserting against it directly is more honest than mocking it.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createProblemDetails, type AccessTokenResponse, type MeResponse, type RegisterRequest } from '@arcatv/shared';

import { ApiError } from '../../src/lib/api/errors.js';
import { tokenStore } from '../../src/lib/auth/token-store.js';

const authApi = vi.hoisted(() => ({
  register: vi.fn(),
  login: vi.fn(),
  refresh: vi.fn(),
  logout: vi.fn(),
  getMe: vi.fn(),
}));

vi.mock('../../src/lib/api/endpoints/auth.api.js', () => authApi);

const clientApi = vi.hoisted(() => ({
  registerUnauthorizedHandler: vi.fn(),
}));

vi.mock('../../src/lib/api/client.js', () => clientApi);

// Imported after the mocks above so both are wired before AuthContext is evaluated.
import { AuthProvider, useAuth } from '../../src/context/AuthContext.js';

const accessTokenResponse: AccessTokenResponse = {
  accessToken: 'access-token-abc',
  tokenType: 'Bearer',
  expiresIn: 900,
};

const meResponse: MeResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'alice@example.com',
  displayName: 'Alice',
  createdAt: '2026-01-01T00:00:00.000Z',
  cloudEnabled: false,
  isAdmin: false,
  twoFactorEnabled: false,
};

const registerInput: RegisterRequest = {
  email: 'bob@example.com',
  password: 'Str0ng!Passw0rd',
  displayName: 'Bob',
};

function makeWrapper(queryClient?: QueryClient): (props: { children: ReactNode }) => ReturnType<typeof AuthProvider> {
  return function Wrapper({ children }: { children: ReactNode }): ReturnType<typeof AuthProvider> {
    return <AuthProvider {...(queryClient ? { queryClient } : {})}>{children}</AuthProvider>;
  };
}

function makeStrictModeWrapper(queryClient?: QueryClient): (props: { children: ReactNode }) => ReturnType<typeof AuthProvider> {
  return function StrictWrapper({ children }: { children: ReactNode }): ReturnType<typeof AuthProvider> {
    return (
      <StrictMode>
        <AuthProvider {...(queryClient ? { queryClient } : {})}>{children}</AuthProvider>
      </StrictMode>
    );
  };
}

function latestUnauthorizedHandler(): () => void {
  const calls = clientApi.registerUnauthorizedHandler.mock.calls as unknown as ReadonlyArray<[() => void]>;
  const lastCall = calls[calls.length - 1];
  if (lastCall === undefined) {
    throw new Error('registerUnauthorizedHandler was never called');
  }
  return lastCall[0];
}

describe('AuthContext', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    tokenStore.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('bootstrap on mount', () => {
    it('should start in the loading status immediately after mount, before refresh() settles', () => {
      authApi.refresh.mockImplementation(() => new Promise<never>(() => {}));

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });

      expect(result.current.status).toBe('loading');
      expect(result.current.user).toBeNull();
    });

    it('should become authenticated with the fetched user when refresh then getMe both succeed', async () => {
      authApi.refresh.mockResolvedValue(accessTokenResponse);
      authApi.getMe.mockResolvedValue(meResponse);

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });

      await waitFor(() => expect(result.current.status).toBe('authenticated'));

      expect(result.current.user).toEqual(meResponse);
      expect(tokenStore.get()).toBe(accessTokenResponse.accessToken);
    });

    it('should become unauthenticated and clear the token store when refresh fails', async () => {
      authApi.refresh.mockRejectedValue(new Error('no refresh token'));

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });

      await waitFor(() => expect(result.current.status).toBe('unauthenticated'));

      expect(result.current.user).toBeNull();
      expect(tokenStore.get()).toBeNull();
      expect(authApi.getMe).not.toHaveBeenCalled();
    });

    it('should become unauthenticated and clear the token store when getMe fails after a successful refresh', async () => {
      authApi.refresh.mockResolvedValue(accessTokenResponse);
      authApi.getMe.mockRejectedValue(new Error('me failed'));

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });

      await waitFor(() => expect(result.current.status).toBe('unauthenticated'));

      expect(result.current.user).toBeNull();
      expect(tokenStore.get()).toBeNull();
    });

    it('should register exactly one unauthorized handler with the API client on mount', () => {
      authApi.refresh.mockRejectedValue(new Error('no session'));

      renderHook(() => useAuth(), { wrapper: makeWrapper() });

      expect(clientApi.registerUnauthorizedHandler).toHaveBeenCalledTimes(1);
      expect(clientApi.registerUnauthorizedHandler).toHaveBeenCalledWith(expect.any(Function));
    });
  });

  describe('unauthorized handler', () => {
    it('should clear the token store and reset to unauthenticated when it fires', async () => {
      authApi.refresh.mockResolvedValue(accessTokenResponse);
      authApi.getMe.mockResolvedValue(meResponse);

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.status).toBe('authenticated'));

      const onUnauthorized = latestUnauthorizedHandler();
      act(() => {
        onUnauthorized();
      });

      await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
      expect(result.current.user).toBeNull();
      expect(tokenStore.get()).toBeNull();
    });

    it('should clear the provided query client when it fires', async () => {
      authApi.refresh.mockResolvedValue(accessTokenResponse);
      authApi.getMe.mockResolvedValue(meResponse);
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const clearSpy = vi.spyOn(queryClient, 'clear');

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper(queryClient) });
      await waitFor(() => expect(result.current.status).toBe('authenticated'));

      const onUnauthorized = latestUnauthorizedHandler();
      act(() => {
        onUnauthorized();
      });

      expect(clearSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('login', () => {
    it('should call auth.api.login, store the access token, fetch the profile and become authenticated', async () => {
      authApi.refresh.mockRejectedValue(new Error('no session'));

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.status).toBe('unauthenticated'));

      authApi.login.mockResolvedValue(accessTokenResponse);
      authApi.getMe.mockResolvedValue(meResponse);

      await act(async () => {
        await result.current.login('alice@example.com', 'S3cret!Passw0rd');
      });

      expect(authApi.login).toHaveBeenCalledWith({ email: 'alice@example.com', password: 'S3cret!Passw0rd' });
      expect(tokenStore.get()).toBe(accessTokenResponse.accessToken);
      expect(result.current.status).toBe('authenticated');
      expect(result.current.user).toEqual(meResponse);
    });

    it('should propagate the error and stay unauthenticated when auth.api.login rejects', async () => {
      authApi.refresh.mockRejectedValue(new Error('no session'));

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.status).toBe('unauthenticated'));

      const loginError = new ApiError(createProblemDetails({ title: 'Invalid credentials', status: 401 }));
      authApi.login.mockRejectedValue(loginError);

      await act(async () => {
        await expect(result.current.login('alice@example.com', 'wrong-password')).rejects.toBe(loginError);
      });

      expect(result.current.status).toBe('unauthenticated');
      expect(result.current.user).toBeNull();
      expect(tokenStore.get()).toBeNull();
      expect(authApi.getMe).not.toHaveBeenCalled();
    });
  });

  describe('register', () => {
    it('should call auth.api.register but not automatically log the user in', async () => {
      authApi.refresh.mockRejectedValue(new Error('no session'));

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.status).toBe('unauthenticated'));

      authApi.register.mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        email: registerInput.email,
        displayName: registerInput.displayName,
        createdAt: '2026-01-01T00:00:00.000Z',
      });

      await act(async () => {
        await result.current.register(registerInput);
      });

      expect(authApi.register).toHaveBeenCalledWith(registerInput);
      expect(authApi.login).not.toHaveBeenCalled();
      expect(authApi.getMe).not.toHaveBeenCalled();
      expect(result.current.status).toBe('unauthenticated');
      expect(result.current.user).toBeNull();
    });
  });

  describe('logout', () => {
    it('should call auth.api.logout, clear the token store and become unauthenticated', async () => {
      authApi.refresh.mockResolvedValue(accessTokenResponse);
      authApi.getMe.mockResolvedValue(meResponse);

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.status).toBe('authenticated'));

      authApi.logout.mockResolvedValue(undefined);

      await act(async () => {
        await result.current.logout();
      });

      expect(authApi.logout).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBe('unauthenticated');
      expect(result.current.user).toBeNull();
      expect(tokenStore.get()).toBeNull();
    });

    it('should still clear the session and resolve (not reject) when auth.api.logout fails on the network', async () => {
      authApi.refresh.mockResolvedValue(accessTokenResponse);
      authApi.getMe.mockResolvedValue(meResponse);

      const { result } = renderHook(() => useAuth(), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.status).toBe('authenticated'));

      authApi.logout.mockRejectedValue(new Error('network down'));

      await act(async () => {
        await expect(result.current.logout()).resolves.toBeUndefined();
      });

      expect(result.current.status).toBe('unauthenticated');
      expect(result.current.user).toBeNull();
      expect(tokenStore.get()).toBeNull();
    });
  });

  describe('useAuth outside of AuthProvider', () => {
    it('should throw a descriptive error instead of returning undefined values', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => renderHook(() => useAuth())).toThrow(/useAuth/i);

      consoleErrorSpy.mockRestore();
    });
  });

  describe('bootstrap under React.StrictMode', () => {
    it('should call authApi.refresh exactly once even when effects are double-invoked (StrictMode)', async () => {
      authApi.refresh.mockResolvedValue(accessTokenResponse);
      authApi.getMe.mockResolvedValue(meResponse);

      const { result } = renderHook(() => useAuth(), { wrapper: makeStrictModeWrapper() });

      // Let the double-invoked (StrictMode) effects and their promise chains settle.
      await waitFor(() => expect(authApi.refresh).toHaveBeenCalled());
      await waitFor(() => expect(result.current.status).toBe('authenticated'));

      // The guard under test must dedupe the StrictMode double-invocation down to a
      // single network round-trip, otherwise the server's refresh-token rotation sees
      // a reuse of the same refresh token and revokes the session.
      expect(authApi.refresh).toHaveBeenCalledTimes(1);
      expect(authApi.getMe).toHaveBeenCalledTimes(1);

      // The happy path must still work: authenticated with the fetched user.
      expect(result.current.user).toEqual(meResponse);
      expect(tokenStore.get()).toBe(accessTokenResponse.accessToken);
    });

    it('should still reach unauthenticated once when refresh rejects under StrictMode', async () => {
      authApi.refresh.mockRejectedValue(new Error('no refresh token'));

      const { result } = renderHook(() => useAuth(), { wrapper: makeStrictModeWrapper() });

      await waitFor(() => expect(authApi.refresh).toHaveBeenCalled());
      await waitFor(() => expect(result.current.status).toBe('unauthenticated'));

      expect(authApi.refresh).toHaveBeenCalledTimes(1);
      expect(authApi.getMe).not.toHaveBeenCalled();
      expect(result.current.user).toBeNull();
      expect(tokenStore.get()).toBeNull();
    });
  });
});

import {
  AuthErrorCode,
  type AccessTokenResponse,
  type LoginRequest,
  type MeResponse,
  type RegisterRequest,
  type RegisterResponse,
} from '@arcatv/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getMe, login, logout, refresh, register } from '../../../src/lib/api/endpoints/auth.api.js';
import { tokenStore } from '../../../src/lib/auth/token-store.js';
import { emptyResponse, getRequestHeader, jsonResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

const registerInput: RegisterRequest = {
  email: 'jane@example.com',
  password: 'Sup3r$ecure!1',
  displayName: 'Jane Doe',
};

const registerOutput: RegisterResponse = {
  id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
  email: 'jane@example.com',
  displayName: 'Jane Doe',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const loginInput: LoginRequest = { email: 'jane@example.com', password: 'whatever-password' };

const tokenOutput: AccessTokenResponse = { accessToken: 'tok-abc', tokenType: 'Bearer', expiresIn: 900 };

const meOutput: MeResponse = {
  id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
  email: 'jane@example.com',
  displayName: 'Jane Doe',
  createdAt: '2026-01-01T00:00:00.000Z',
  cloudEnabled: false,
  isAdmin: false,
  twoFactorEnabled: false,
};

describe('auth.api', () => {
  beforeEach(() => {
    tokenStore.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('register', () => {
    it('should POST to /auth/register without an auth token, even if one is stored', async () => {
      tokenStore.set('leftover-token');
      const { callLogFor } = mockFetch({ 'POST /auth/register': jsonResponse(201, registerOutput) });

      const result = await register(registerInput);

      expect(result).toEqual(registerOutput);
      const [call] = callLogFor('POST /auth/register');
      expect(call?.init?.method).toBe('POST');
      expect(getRequestHeader(call?.init, 'Authorization')).toBeUndefined();
      expect(JSON.parse((call?.init?.body as string | undefined) ?? '{}')).toEqual(registerInput);
    });

    it('should surface an ApiError with EMAIL_ALREADY_EXISTS when the server rejects a duplicate email', async () => {
      mockFetch({
        'POST /auth/register': problemResponse(409, {
          title: 'Conflict',
          code: AuthErrorCode.EMAIL_ALREADY_EXISTS,
          detail: 'This email is already registered',
        }),
      });

      await expect(register(registerInput)).rejects.toMatchObject({
        status: 409,
        code: AuthErrorCode.EMAIL_ALREADY_EXISTS,
      });
    });

    it('should reject when the server response does not conform to registerResponseSchema', async () => {
      mockFetch({ 'POST /auth/register': jsonResponse(201, { id: 'not-a-uuid' }) });

      await expect(register(registerInput)).rejects.toThrow();
    });
  });

  describe('login', () => {
    it('should POST to /auth/login without an auth token', async () => {
      const { callLogFor } = mockFetch({ 'POST /auth/login': jsonResponse(200, tokenOutput) });

      const result = await login(loginInput);

      expect(result).toEqual(tokenOutput);
      const [call] = callLogFor('POST /auth/login');
      expect(call?.init?.method).toBe('POST');
      expect(getRequestHeader(call?.init, 'Authorization')).toBeUndefined();
    });

    it('should surface an ApiError with INVALID_CREDENTIALS on bad credentials', async () => {
      mockFetch({
        'POST /auth/login': problemResponse(401, {
          title: 'Unauthorized',
          code: AuthErrorCode.INVALID_CREDENTIALS,
        }),
      });

      await expect(login(loginInput)).rejects.toMatchObject({
        status: 401,
        code: AuthErrorCode.INVALID_CREDENTIALS,
      });
    });

    it('should reject when the server response does not conform to accessTokenResponseSchema', async () => {
      mockFetch({ 'POST /auth/login': jsonResponse(200, { accessToken: 'tok' }) });

      await expect(login(loginInput)).rejects.toThrow();
    });
  });

  describe('refresh', () => {
    it('should POST to /auth/refresh without an auth token, even if one is stored', async () => {
      tokenStore.set('leftover-token');
      const { callLogFor } = mockFetch({ 'POST /auth/refresh': jsonResponse(200, tokenOutput) });

      const result = await refresh();

      expect(result).toEqual(tokenOutput);
      const [call] = callLogFor('POST /auth/refresh');
      expect(getRequestHeader(call?.init, 'Authorization')).toBeUndefined();
    });

    it('should surface an ApiError with REFRESH_TOKEN_REUSED when the refresh token was already used', async () => {
      mockFetch({
        'POST /auth/refresh': problemResponse(401, {
          title: 'Unauthorized',
          code: AuthErrorCode.REFRESH_TOKEN_REUSED,
        }),
      });

      await expect(refresh()).rejects.toMatchObject({
        status: 401,
        code: AuthErrorCode.REFRESH_TOKEN_REUSED,
      });
    });
  });

  describe('logout', () => {
    it('should POST to /auth/logout without an auth token and resolve to undefined', async () => {
      tokenStore.set('leftover-token');
      const { callLogFor } = mockFetch({ 'POST /auth/logout': emptyResponse(204) });

      const result = await logout();

      expect(result).toBeUndefined();
      const [call] = callLogFor('POST /auth/logout');
      expect(call?.init?.method).toBe('POST');
      expect(getRequestHeader(call?.init, 'Authorization')).toBeUndefined();
    });
  });

  describe('getMe', () => {
    it('should GET /auth/me with the Bearer token from the token store', async () => {
      tokenStore.set('session-token');
      const { callLogFor } = mockFetch({ 'GET /auth/me': jsonResponse(200, meOutput) });

      const result = await getMe();

      expect(result).toEqual(meOutput);
      const [call] = callLogFor('GET /auth/me');
      expect(getRequestHeader(call?.init, 'Authorization')).toBe('Bearer session-token');
    });

    it('should surface an ApiError with USER_NOT_FOUND when the current user no longer exists', async () => {
      tokenStore.set('session-token');
      mockFetch({
        'GET /auth/me': problemResponse(404, { title: 'Not Found', code: AuthErrorCode.USER_NOT_FOUND }),
      });

      await expect(getMe()).rejects.toMatchObject({ status: 404, code: AuthErrorCode.USER_NOT_FOUND });
    });

    it('should reject when the server response does not conform to meResponseSchema', async () => {
      tokenStore.set('session-token');
      mockFetch({ 'GET /auth/me': jsonResponse(200, { id: 'nope' }) });

      await expect(getMe()).rejects.toThrow();
    });
  });
});

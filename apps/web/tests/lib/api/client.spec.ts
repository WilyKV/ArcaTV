import { AuthErrorCode, accessTokenResponseSchema, meResponseSchema, type AccessTokenResponse } from '@bingelog/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiRequest, apiRequestParsed, registerUnauthorizedHandler } from '../../../src/lib/api/client.js';
import { ApiError } from '../../../src/lib/api/errors.js';
import { tokenStore } from '../../../src/lib/auth/token-store.js';
import { emptyResponse, getRequestHeader, jsonResponse, malformedResponse, mockFetch, problemResponse } from '../../helpers/fetch.js';

const accessTokenBody: AccessTokenResponse = {
  accessToken: 'new-token',
  tokenType: 'Bearer',
  expiresIn: 900,
};

describe('apiRequest', () => {
  beforeEach(() => {
    tokenStore.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('request construction', () => {
    it('should call fetch with a URL built from the API base URL and the given path', async () => {
      const { callLogFor } = mockFetch({ 'GET /widgets': jsonResponse(200, { ok: true }) });

      await apiRequest('/widgets');

      const [call] = callLogFor('GET /widgets');
      expect(call?.url).toContain('/widgets');
    });

    it('should default to a GET request when no method is given', async () => {
      const { callLogFor } = mockFetch({ 'GET /widgets': jsonResponse(200, {}) });

      await apiRequest('/widgets');

      const [call] = callLogFor('GET /widgets');
      expect(call?.init?.method ?? 'GET').toBe('GET');
    });

    it('should send credentials: include on every request', async () => {
      const { callLogFor } = mockFetch({ 'GET /widgets': jsonResponse(200, {}) });

      await apiRequest('/widgets');

      const [call] = callLogFor('GET /widgets');
      expect(call?.init?.credentials).toBe('include');
    });

    it('should serialize the query object into a querystring, skipping undefined values', async () => {
      const { callLogFor } = mockFetch({ 'GET /widgets': jsonResponse(200, {}) });

      await apiRequest('/widgets', { query: { page: 2, q: 'batman', filter: undefined } });

      const [call] = callLogFor('GET /widgets');
      const search = new URL(call?.url ?? '').searchParams;
      expect(search.get('page')).toBe('2');
      expect(search.get('q')).toBe('batman');
      expect(search.has('filter')).toBe(false);
    });

    it('should send a JSON content-type header and a stringified body when a body is given', async () => {
      const { callLogFor } = mockFetch({ 'POST /widgets': jsonResponse(201, { id: '1' }) });

      await apiRequest('/widgets', { method: 'POST', body: { name: 'gizmo' } });

      const [call] = callLogFor('POST /widgets');
      expect(getRequestHeader(call?.init, 'Content-Type')).toBe('application/json');
      expect(call?.init?.body).toBe(JSON.stringify({ name: 'gizmo' }));
    });

    it('should not send a body when none is given', async () => {
      const { callLogFor } = mockFetch({ 'GET /widgets': jsonResponse(200, {}) });

      await apiRequest('/widgets');

      const [call] = callLogFor('GET /widgets');
      expect(call?.init?.body).toBeUndefined();
    });

    it('should keep serializing a plain object body to JSON (non-regression lock for the JSON path)', async () => {
      const { callLogFor } = mockFetch({ 'POST /widgets': jsonResponse(201, { id: '1' }) });

      await apiRequest('/widgets', { method: 'POST', body: { name: 'gizmo', nested: { a: 1 } } });

      const [call] = callLogFor('POST /widgets');
      expect(getRequestHeader(call?.init, 'Content-Type')).toBe('application/json');
      expect(call?.init?.body).toBe(JSON.stringify({ name: 'gizmo', nested: { a: 1 } }));
      expect(call?.init?.body instanceof FormData).toBe(false);
    });
  });

  /**
   * ==========================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — T-g.1 (patch client multipart)
   * ==========================================================================
   * These tests require `buildInit` (apps/web/src/lib/api/client.ts, ~L44-48)
   * to grow a FormData branch. The body-serialization block:
   *
   *   const headers: Record<string, string> = {};
   *   if (options.body !== undefined) {
   *     headers['Content-Type'] = 'application/json';
   *     init.body = JSON.stringify(options.body);
   *   }
   *
   * becomes a two-branch conditional that leaves the JSON path UNCHANGED:
   *
   *   const headers: Record<string, string> = {};
   *   if (options.body instanceof FormData) {
   *     // Multipart upload: pass the FormData through untouched. Do NOT set
   *     // Content-Type — the browser must add its own `multipart/form-data;
   *     // boundary=...` header, and JSON.stringify would destroy the payload.
   *     init.body = options.body;
   *   } else if (options.body !== undefined) {
   *     headers['Content-Type'] = 'application/json';
   *     init.body = JSON.stringify(options.body);
   *   }
   *
   * Everything else in `buildInit`/`performRequest` stays as-is: the
   * Authorization header is still appended after this block (so auth is
   * preserved for uploads), and retry-on-401 replays the SAME `options`
   * object — hence the same FormData instance — because `performRequest`
   * recurses with the original `options`.
   *
   * jsdom (the vitest environment for apps/web) provides a global `FormData`
   * constructor and `instanceof FormData` works, so these tests run without
   * any extra polyfill. The mockFetch helper records `init.body` verbatim,
   * so `toBe(formData)` identity assertions hold.
   * ==========================================================================
   */
  describe('multipart body / FormData', () => {
    it('should pass a FormData body through untouched instead of JSON-stringifying it', async () => {
      const form = new FormData();
      form.append('file', new Blob(['zip-bytes'], { type: 'application/zip' }), 'export.zip');
      const { callLogFor } = mockFetch({ 'POST /imports': jsonResponse(201, { id: 'job-1' }) });

      await apiRequest('/imports', { method: 'POST', body: form });

      const [call] = callLogFor('POST /imports');
      expect(call?.init?.body).toBe(form);
      expect(call?.init?.body instanceof FormData).toBe(true);
      expect(typeof call?.init?.body).not.toBe('string');
    });

    it('should NOT set a Content-Type header for a FormData body (browser sets the boundary)', async () => {
      const form = new FormData();
      form.append('file', new Blob(['zip-bytes']), 'export.zip');
      const { callLogFor } = mockFetch({ 'POST /imports': jsonResponse(201, { id: 'job-1' }) });

      await apiRequest('/imports', { method: 'POST', body: form });

      const [call] = callLogFor('POST /imports');
      expect(getRequestHeader(call?.init, 'Content-Type')).toBeUndefined();
    });

    it('should still attach the Bearer token for a FormData upload (auth preserved)', async () => {
      tokenStore.set('session-token');
      const form = new FormData();
      form.append('file', new Blob(['zip-bytes']), 'export.zip');
      const { callLogFor } = mockFetch({ 'POST /imports': jsonResponse(201, { id: 'job-1' }) });

      await apiRequest('/imports', { method: 'POST', body: form });

      const [call] = callLogFor('POST /imports');
      expect(getRequestHeader(call?.init, 'Authorization')).toBe('Bearer session-token');
    });

    it('should replay the SAME FormData body when retrying after a 401 refresh', async () => {
      tokenStore.set('expired-token');
      const form = new FormData();
      form.append('file', new Blob(['zip-bytes']), 'export.zip');
      const { callsFor, callLogFor } = mockFetch({
        'POST /imports': [
          problemResponse(401, { title: 'Unauthorized', code: AuthErrorCode.INVALID_CREDENTIALS }),
          jsonResponse(201, { id: 'job-1' }),
        ],
        'POST /auth/refresh': jsonResponse(200, accessTokenBody),
      });

      const result = await apiRequest('/imports', { method: 'POST', body: form });

      expect(result).toEqual({ id: 'job-1' });
      expect(callsFor('POST /imports')).toBe(2);
      expect(callsFor('POST /auth/refresh')).toBe(1);

      const [firstCall, secondCall] = callLogFor('POST /imports');
      expect(firstCall?.init?.body).toBe(form);
      expect(secondCall?.init?.body).toBe(form);
      expect(secondCall?.init?.body instanceof FormData).toBe(true);
      expect(getRequestHeader(secondCall?.init, 'Authorization')).toBe('Bearer new-token');
      expect(getRequestHeader(secondCall?.init, 'Content-Type')).toBeUndefined();
    });
  });

  describe('authorization header', () => {
    it('should attach a Bearer token from the token store by default', async () => {
      tokenStore.set('session-token');
      const { callLogFor } = mockFetch({ 'GET /me': jsonResponse(200, {}) });

      await apiRequest('/me');

      const [call] = callLogFor('GET /me');
      expect(getRequestHeader(call?.init, 'Authorization')).toBe('Bearer session-token');
    });

    it('should not attach an Authorization header when no token is stored', async () => {
      const { callLogFor } = mockFetch({ 'GET /me': jsonResponse(200, {}) });

      await apiRequest('/me');

      const [call] = callLogFor('GET /me');
      expect(getRequestHeader(call?.init, 'Authorization')).toBeUndefined();
    });

    it('should not attach an Authorization header when auth is false, even with a stored token', async () => {
      tokenStore.set('session-token');
      const { callLogFor } = mockFetch({ 'POST /auth/login': jsonResponse(200, {}) });

      await apiRequest('/auth/login', { method: 'POST', auth: false, body: {} });

      const [call] = callLogFor('POST /auth/login');
      expect(getRequestHeader(call?.init, 'Authorization')).toBeUndefined();
    });
  });

  describe('successful responses', () => {
    it('should resolve with the parsed JSON body on a 2xx response', async () => {
      mockFetch({ 'GET /widgets': jsonResponse(200, { id: '1', name: 'gizmo' }) });

      const result = await apiRequest('/widgets');

      expect(result).toEqual({ id: '1', name: 'gizmo' });
    });

    it('should resolve with undefined on a 204 No Content response', async () => {
      mockFetch({ 'DELETE /widgets/1': emptyResponse(204) });

      const result = await apiRequest('/widgets/1', { method: 'DELETE' });

      expect(result).toBeUndefined();
    });
  });

  describe('error responses', () => {
    it('should reject with an ApiError built from a valid problem+json body', async () => {
      mockFetch({
        'GET /widgets/404': problemResponse(404, {
          title: 'Not Found',
          detail: 'Widget 404 does not exist',
          code: 'NOT_FOUND',
        }),
      });

      await expect(apiRequest('/widgets/404')).rejects.toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
        message: 'Widget 404 does not exist',
      });
    });

    it('should reject with an instance of ApiError', async () => {
      mockFetch({ 'GET /boom': problemResponse(400, { title: 'Bad Request' }) });

      await expect(apiRequest('/boom')).rejects.toBeInstanceOf(ApiError);
    });

    it('should build a synthetic ApiError from the HTTP status when the error body is not valid problem+json', async () => {
      mockFetch({ 'GET /down': malformedResponse(502, '<html>Bad Gateway</html>') });

      const error = (await apiRequest('/down').catch((caught: unknown) => caught)) as ApiError;

      expect(error).toBeInstanceOf(ApiError);
      expect(error.status).toBe(502);
      expect(error.problem.status).toBe(502);
      expect(typeof error.problem.title).toBe('string');
      expect(error.problem.title.length).toBeGreaterThan(0);
    });
  });

  describe('retry on 401', () => {
    it('should refresh the token and replay the original request exactly once on a 401', async () => {
      tokenStore.set('expired-token');
      const { callsFor, callLogFor } = mockFetch({
        'GET /profile': [
          problemResponse(401, { title: 'Unauthorized', code: AuthErrorCode.INVALID_CREDENTIALS }),
          jsonResponse(200, { id: 'user-1' }),
        ],
        'POST /auth/refresh': jsonResponse(200, accessTokenBody),
      });

      const result = await apiRequest('/profile');

      expect(result).toEqual({ id: 'user-1' });
      expect(callsFor('GET /profile')).toBe(2);
      expect(callsFor('POST /auth/refresh')).toBe(1);
      expect(tokenStore.get()).toBe('new-token');

      const [, secondProfileCall] = callLogFor('GET /profile');
      expect(getRequestHeader(secondProfileCall?.init, 'Authorization')).toBe('Bearer new-token');
    });

    it('should call the refresh endpoint without a Bearer token but with credentials: include', async () => {
      tokenStore.set('expired-token');
      const { callLogFor } = mockFetch({
        'GET /profile': [problemResponse(401, { title: 'Unauthorized' }), jsonResponse(200, { id: 'user-1' })],
        'POST /auth/refresh': jsonResponse(200, accessTokenBody),
      });

      await apiRequest('/profile');

      const [refreshCall] = callLogFor('POST /auth/refresh');
      expect(getRequestHeader(refreshCall?.init, 'Authorization')).toBeUndefined();
      expect(refreshCall?.init?.credentials).toBe('include');
    });

    it('should call the unauthorized handler, clear the token store and propagate the original 401 when refresh fails', async () => {
      tokenStore.set('expired-token');
      const onUnauthorized = vi.fn();
      registerUnauthorizedHandler(onUnauthorized);

      const { callsFor } = mockFetch({
        'GET /profile': problemResponse(401, { title: 'Unauthorized', code: AuthErrorCode.INVALID_CREDENTIALS }),
        'POST /auth/refresh': problemResponse(401, {
          title: 'Unauthorized',
          code: AuthErrorCode.REFRESH_TOKEN_INVALID,
        }),
      });

      await expect(apiRequest('/profile')).rejects.toMatchObject({
        status: 401,
        code: AuthErrorCode.INVALID_CREDENTIALS,
      });

      expect(onUnauthorized).toHaveBeenCalledTimes(1);
      expect(tokenStore.get()).toBeNull();
      expect(callsFor('POST /auth/refresh')).toBe(1);
      expect(callsFor('GET /profile')).toBe(1);
    });

    it('should not retry a request made with auth: false when it receives a 401', async () => {
      const { callsFor } = mockFetch({
        'POST /auth/login': problemResponse(401, {
          title: 'Unauthorized',
          code: AuthErrorCode.INVALID_CREDENTIALS,
        }),
      });

      await expect(apiRequest('/auth/login', { method: 'POST', auth: false, body: {} })).rejects.toMatchObject({
        status: 401,
      });

      expect(callsFor('POST /auth/refresh')).toBe(0);
    });

    it('should deduplicate concurrent 401s into a single refresh call', async () => {
      tokenStore.set('expired-token');
      const { callsFor } = mockFetch({
        'GET /a': [problemResponse(401, { title: 'Unauthorized' }), jsonResponse(200, { value: 'a' })],
        'GET /b': [problemResponse(401, { title: 'Unauthorized' }), jsonResponse(200, { value: 'b' })],
        'POST /auth/refresh': jsonResponse(200, accessTokenBody),
      });

      const [resultA, resultB] = await Promise.all([apiRequest('/a'), apiRequest('/b')]);

      expect(resultA).toEqual({ value: 'a' });
      expect(resultB).toEqual({ value: 'b' });
      expect(callsFor('POST /auth/refresh')).toBe(1);
      expect(tokenStore.get()).toBe('new-token');
    });
  });
});

describe('apiRequestParsed', () => {
  beforeEach(() => {
    tokenStore.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should return data validated and typed by the given schema', async () => {
    mockFetch({ 'POST /auth/login': jsonResponse(200, accessTokenBody) });

    const result = await apiRequestParsed(accessTokenResponseSchema, '/auth/login', {
      method: 'POST',
      auth: false,
      body: {},
    });

    expect(result).toEqual(accessTokenBody);
  });

  it('should reject when the response body does not conform to the given schema', async () => {
    mockFetch({ 'GET /auth/me': jsonResponse(200, { id: 'not-a-uuid' }) });

    await expect(apiRequestParsed(meResponseSchema, '/auth/me')).rejects.toThrow();
  });
});

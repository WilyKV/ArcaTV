import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  emptyResponse,
  getRequestHeader,
  jsonResponse,
  malformedResponse,
  mockFetch,
  problemResponse,
} from './fetch.js';

describe('mockFetch test helper', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should install a mock function on globalThis.fetch', () => {
    mockFetch({ 'GET /ping': jsonResponse(200, { pong: true }) });

    expect(vi.isMockFunction(fetch)).toBe(true);
  });

  it('should route a request to the handler matching its method and path', async () => {
    mockFetch({ 'GET /ping': jsonResponse(200, { pong: true }) });

    const response = await fetch('http://localhost:3080/api/v1/ping');
    const body = (await response.json()) as Record<string, unknown>;

    expect(body).toEqual({ pong: true });
  });

  it('should distinguish routes by method on the same path', async () => {
    mockFetch({
      'GET /widgets': jsonResponse(200, { list: [] }),
      'POST /widgets': jsonResponse(201, { id: '1' }),
    });

    const getResponse = await fetch('http://localhost/api/v1/widgets', { method: 'GET' });
    const postResponse = await fetch('http://localhost/api/v1/widgets', { method: 'POST' });

    expect(await getResponse.json()).toEqual({ list: [] });
    expect(await postResponse.json()).toEqual({ id: '1' });
  });

  it('should reject a request with no matching route', async () => {
    mockFetch({ 'GET /known': jsonResponse(200, {}) });

    await expect(fetch('http://localhost/api/v1/unknown')).rejects.toThrow(/no route configured/);
  });

  it('should count calls per route independently', async () => {
    const { callsFor } = mockFetch({
      'GET /a': jsonResponse(200, {}),
      'GET /b': jsonResponse(200, {}),
    });

    await fetch('http://localhost/api/v1/a');
    await fetch('http://localhost/api/v1/a');
    await fetch('http://localhost/api/v1/b');

    expect(callsFor('GET /a')).toBe(2);
    expect(callsFor('GET /b')).toBe(1);
  });

  it('should return 0 calls for a route that was never invoked', () => {
    const { callsFor } = mockFetch({ 'GET /a': jsonResponse(200, {}) });

    expect(callsFor('GET /a')).toBe(0);
  });

  it('should record the url and init of each call to a route', async () => {
    const { callLogFor } = mockFetch({ 'POST /a': jsonResponse(200, {}) });

    await fetch('http://localhost/api/v1/a', { method: 'POST', body: '{"x":1}' });

    const [call] = callLogFor('POST /a');
    expect(call?.url).toBe('http://localhost/api/v1/a');
    expect(call?.init?.method).toBe('POST');
  });

  it('should consume an array of responses in order across successive calls', async () => {
    const { callsFor } = mockFetch({
      'GET /flaky': [jsonResponse(500, {}), jsonResponse(200, { ok: true })],
    });

    const first = await fetch('http://localhost/api/v1/flaky');
    const second = await fetch('http://localhost/api/v1/flaky');

    expect(first.status).toBe(500);
    expect(second.status).toBe(200);
    expect(callsFor('GET /flaky')).toBe(2);
  });

  it('should repeat the last response once an array route is exhausted', async () => {
    mockFetch({ 'GET /flaky': [jsonResponse(500, {}), jsonResponse(200, { ok: true })] });

    await fetch('http://localhost/api/v1/flaky');
    await fetch('http://localhost/api/v1/flaky');
    const third = await fetch('http://localhost/api/v1/flaky');

    expect(third.status).toBe(200);
  });

  it('should build a problem+json body defaulting type to about:blank', async () => {
    mockFetch({ 'GET /err': problemResponse(404, { title: 'Not Found' }) });

    const response = await fetch('http://localhost/api/v1/err');
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(404);
    expect(body['type']).toBe('about:blank');
    expect(body['title']).toBe('Not Found');
    expect(body['status']).toBe(404);
    expect(body['code']).toBeUndefined();
  });

  it('should include optional problem fields only when provided', async () => {
    mockFetch({
      'GET /err': problemResponse(422, {
        title: 'Validation failed',
        code: 'VALIDATION_ERROR',
        detail: 'email is invalid',
        errors: [{ field: 'email', message: 'invalid' }],
      }),
    });

    const response = await fetch('http://localhost/api/v1/err');
    const body = (await response.json()) as Record<string, unknown>;

    expect(body['code']).toBe('VALIDATION_ERROR');
    expect(body['detail']).toBe('email is invalid');
    expect(body['errors']).toEqual([{ field: 'email', message: 'invalid' }]);
  });

  it('should reject json() and resolve an empty string from text() for emptyResponse', async () => {
    mockFetch({ 'DELETE /a': emptyResponse(204) });

    const response = await fetch('http://localhost/api/v1/a', { method: 'DELETE' });

    expect(response.status).toBe(204);
    expect(response.ok).toBe(true);
    await expect(response.json()).rejects.toBeInstanceOf(SyntaxError);
    await expect(response.text()).resolves.toBe('');
  });

  it('should reject json() and expose the raw body from text() for malformedResponse', async () => {
    mockFetch({ 'GET /down': malformedResponse(502, '<html>Bad Gateway</html>') });

    const response = await fetch('http://localhost/api/v1/down');

    expect(response.status).toBe(502);
    expect(response.ok).toBe(false);
    await expect(response.json()).rejects.toBeInstanceOf(SyntaxError);
    await expect(response.text()).resolves.toBe('<html>Bad Gateway</html>');
  });

  describe('getRequestHeader', () => {
    it('should read a header from a plain record, case-insensitively', () => {
      expect(getRequestHeader({ headers: { Authorization: 'Bearer x' } }, 'authorization')).toBe('Bearer x');
    });

    it('should read a header from a Headers instance', () => {
      const headers = new Headers();
      headers.set('Authorization', 'Bearer y');

      expect(getRequestHeader({ headers }, 'Authorization')).toBe('Bearer y');
    });

    it('should read a header from an array of tuples', () => {
      expect(getRequestHeader({ headers: [['Authorization', 'Bearer z']] }, 'authorization')).toBe('Bearer z');
    });

    it('should return undefined when the header is absent', () => {
      expect(getRequestHeader({ headers: { 'Content-Type': 'application/json' } }, 'Authorization')).toBeUndefined();
    });

    it('should return undefined when init has no headers at all', () => {
      expect(getRequestHeader({}, 'Authorization')).toBeUndefined();
    });
  });
});

/**
 * Test-only helper for mocking `globalThis.fetch` without repeating
 * `vi.stubGlobal` boilerplate in every spec.
 *
 * Usage:
 *
 * ```ts
 * import { mockFetch, jsonResponse, problemResponse } from '../../helpers/fetch.js';
 *
 * const { callsFor, callLogFor } = mockFetch({
 *   'GET /auth/me': jsonResponse(200, { id: '...' }),
 *   'POST /auth/refresh': problemResponse(401, { title: 'Unauthorized' }),
 * });
 *
 * // ... exercise the code under test ...
 *
 * expect(callsFor('POST /auth/refresh')).toBe(1);
 * ```
 *
 * Routes are keyed as `"METHOD /path"` and matched against the *pathname*
 * of the request URL (suffix match), so the helper is agnostic to whatever
 * API base URL the code under test uses.
 *
 * Remember to call `vi.unstubAllGlobals()` in `afterEach` to uninstall the
 * mock between tests.
 */
import { vi } from 'vitest';

export interface MockResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export interface ProblemInput {
  title: string;
  code?: string;
  detail?: string;
  type?: string;
  instance?: string;
  timestamp?: string;
  errors?: Array<{ field: string; message: string }>;
}

export interface CallRecord {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

export type RouteHandler = (call: {
  readonly callIndex: number;
  readonly url: string;
  readonly init: RequestInit | undefined;
}) => MockResponse;

export type RouteDefinition = MockResponse | readonly MockResponse[] | RouteHandler;

export interface MockedFetch {
  readonly fetchMock: ReturnType<typeof vi.fn>;
  readonly callsFor: (routeKey: string) => number;
  readonly callLogFor: (routeKey: string) => readonly CallRecord[];
}

function headerLookup(entries: Record<string, string>): { get(name: string): string | null } {
  return {
    get(name: string): string | null {
      const key = Object.keys(entries).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
      return key === undefined ? null : (entries[key] ?? null);
    },
  };
}

export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): MockResponse {
  const allHeaders: Record<string, string> = { 'content-type': 'application/json', ...headers };
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: headerLookup(allHeaders),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

export function problemResponse(status: number, problem: ProblemInput): MockResponse {
  const body: Record<string, unknown> = {
    type: problem.type ?? 'about:blank',
    title: problem.title,
    status,
  };
  if (problem.detail !== undefined) body['detail'] = problem.detail;
  if (problem.instance !== undefined) body['instance'] = problem.instance;
  if (problem.code !== undefined) body['code'] = problem.code;
  if (problem.timestamp !== undefined) body['timestamp'] = problem.timestamp;
  if (problem.errors !== undefined) body['errors'] = problem.errors;

  return jsonResponse(status, body, { 'content-type': 'application/problem+json' });
}

export function emptyResponse(status = 204): MockResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: headerLookup({ 'content-length': '0' }),
    json: () => Promise.reject(new SyntaxError('Unexpected end of JSON input')),
    text: () => Promise.resolve(''),
  };
}

export function malformedResponse(status: number, rawBody = '<html>Error</html>'): MockResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: headerLookup({ 'content-type': 'text/html' }),
    json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON at position 0')),
    text: () => Promise.resolve(rawBody),
  };
}

function isRouteHandler(def: RouteDefinition): def is RouteHandler {
  return typeof def === 'function';
}

/**
 * Explicit type guard for the array-of-responses branch of `RouteDefinition`.
 *
 * `Array.isArray()` alone does not reliably narrow the negative (non-array)
 * case of a `MockResponse | readonly MockResponse[]` union under TS 5.9, so
 * the guard is spelled out as a named predicate instead.
 */
function isResponseArray(def: MockResponse | readonly MockResponse[]): def is readonly MockResponse[] {
  return Array.isArray(def);
}

function resolveRoute(
  routes: Record<string, RouteDefinition>,
  method: string,
  url: string,
): { key: string; def: RouteDefinition } | undefined {
  const pathname = new URL(url).pathname;
  for (const key of Object.keys(routes)) {
    const separatorIndex = key.indexOf(' ');
    const routeMethod = key.slice(0, separatorIndex);
    const routePath = key.slice(separatorIndex + 1);
    if (routeMethod === method && pathname.endsWith(routePath)) {
      const def = routes[key];
      if (def !== undefined) {
        return { key, def };
      }
    }
  }
  return undefined;
}

export function mockFetch(routes: Record<string, RouteDefinition>): MockedFetch {
  const callCounts = new Map<string, number>();
  const callLogs = new Map<string, CallRecord[]>();

  const fetchMock = vi.fn((input: string | URL | Request, init?: RequestInit): Promise<MockResponse> => {
    const url = typeof input === 'string' ? input : input instanceof Request ? input.url : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const matched = resolveRoute(routes, method, url);
    if (!matched) {
      return Promise.reject(new Error(`mockFetch: no route configured for "${method} ${url}"`));
    }
    const { key, def } = matched;
    const callIndex = callCounts.get(key) ?? 0;
    callCounts.set(key, callIndex + 1);
    const log = callLogs.get(key) ?? [];
    log.push({ url, init });
    callLogs.set(key, log);

    if (isRouteHandler(def)) {
      return Promise.resolve(def({ callIndex, url, init }));
    }
    if (isResponseArray(def)) {
      const index = Math.min(callIndex, def.length - 1);
      const response = def[index];
      if (response === undefined) {
        return Promise.reject(new Error(`mockFetch: empty response array for route "${key}"`));
      }
      return Promise.resolve(response);
    }
    return Promise.resolve(def);
  });

  vi.stubGlobal('fetch', fetchMock);

  return {
    fetchMock,
    callsFor: (routeKey: string): number => callCounts.get(routeKey) ?? 0,
    callLogFor: (routeKey: string): readonly CallRecord[] => callLogs.get(routeKey) ?? [],
  };
}

/**
 * Reads a header from a `RequestInit`, regardless of whether the code under
 * test represents headers as a plain record, a `Headers` instance, or an
 * array of `[name, value]` tuples.
 */
export function getRequestHeader(init: RequestInit | undefined, name: string): string | undefined {
  const headers = init?.headers;
  if (headers === undefined) return undefined;
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([candidate]) => candidate.toLowerCase() === name.toLowerCase());
    return found?.[1];
  }
  const record = headers;
  const key = Object.keys(record).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : record[key];
}

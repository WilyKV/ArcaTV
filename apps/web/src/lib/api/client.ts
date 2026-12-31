import { createProblemDetails, problemDetailsSchema } from '@arcatv/shared';

import { ApiError } from './errors.js';
import { tokenStore } from '../auth/token-store.js';

const API_BASE_URL: string = import.meta.env['VITE_API_BASE_URL'] ?? 'http://localhost:3080/api/v1';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  signal?: AbortSignal;
  auth?: boolean;
}

interface RefreshResponseBody {
  readonly accessToken: string;
}

const unauthorizedHandlers = new Set<() => void>();
let refreshInFlight: Promise<boolean> | null = null;

/**
 * Resolves an API base + path into an absolute URL. `base` may be absolute
 * (e.g. `http://localhost:3080/api/v1`, used in dev where the API and web
 * apps run on different origins) or relative (e.g. `/api/v1`, used in
 * production behind a single-origin reverse proxy). Passing
 * `window.location.origin` as the second argument to the `URL` constructor
 * is a no-op when `base` is already absolute — it's only consulted to
 * resolve a relative base — so this keeps both deployment modes working.
 */
export function resolveApiUrl(base: string, path: string): URL {
  return new URL(`${base}${path}`, window.location.origin);
}

export function publicApiUrl(path: string): URL {
  return resolveApiUrl(API_BASE_URL, path);
}

function buildUrl(path: string, query: RequestOptions['query']): string {
  const url = publicApiUrl(path);
  if (query === undefined) return url.toString();

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function buildInit(options: RequestOptions): RequestInit {
  const init: RequestInit = {
    method: options.method ?? 'GET',
    credentials: 'include',
  };
  if (options.signal !== undefined) {
    init.signal = options.signal;
  }

  const headers: Record<string, string> = {};
  if (options.body instanceof FormData) {
    init.body = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }

  const token = tokenStore.get();
  if (options.auth !== false && token !== null) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (Object.keys(headers).length > 0) {
    init.headers = headers;
  }
  return init;
}

async function parseErrorBody(response: Response): Promise<ApiError> {
  const raw: unknown = await response.json().catch((): undefined => undefined);
  const parsed = raw === undefined ? undefined : problemDetailsSchema.safeParse(raw);

  const problem =
    parsed?.success === true
      ? parsed.data
      : createProblemDetails({
          title: `Request failed with status ${response.status}`,
          status: response.status,
        });

  return new ApiError(problem);
}

function isRefreshResponseBody(value: unknown): value is RefreshResponseBody {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { accessToken?: unknown }).accessToken === 'string'
  );
}

async function performRefresh(): Promise<boolean> {
  try {
    const data = await performRequest('/auth/refresh', { method: 'POST', auth: false }, true);
    if (!isRefreshResponseBody(data)) return false;
    tokenStore.set(data.accessToken);
    return true;
  } catch {
    return false;
  }
}

async function ensureRefreshed(): Promise<boolean> {
  if (refreshInFlight === null) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

function notifyUnauthorized(): void {
  for (const handler of unauthorizedHandlers) {
    handler();
  }
}

async function performRequest(path: string, options: RequestOptions, retried: boolean): Promise<unknown> {
  const response = await fetch(buildUrl(path, options.query), buildInit(options));

  if (response.status === 204) return undefined;
  if (response.ok) return response.json();

  const error = await parseErrorBody(response);

  const shouldRetryAfterRefresh = response.status === 401 && options.auth !== false && !retried;
  if (!shouldRetryAfterRefresh) {
    throw error;
  }

  const refreshed = await ensureRefreshed();
  if (refreshed) {
    return performRequest(path, options, true);
  }

  notifyUnauthorized();
  tokenStore.clear();
  throw error;
}

export async function apiRequest(path: string, options: RequestOptions = {}): Promise<unknown> {
  return performRequest(path, options, false);
}

export function registerUnauthorizedHandler(callback: () => void): void {
  unauthorizedHandlers.add(callback);
}

export async function apiRequestParsed<T>(
  schema: { parse: (data: unknown) => T },
  path: string,
  options?: RequestOptions,
): Promise<T> {
  const data = await apiRequest(path, options);
  return schema.parse(data);
}

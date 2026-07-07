import { AuthErrorCode } from '@bingelog/shared';

import { ApiError } from '../api/errors.js';

const AUTH_ERROR_CODES = new Set<string>(Object.values(AuthErrorCode));

/**
 * Maps an unknown error thrown by `useAuth().login`/`useAuth().register`
 * (or anything else, defensively) to an i18n key. `ApiError`s carrying a
 * recognised `AuthErrorCode` resolve to `errors.auth.<CODE>`; everything
 * else (unknown code, no code, not an `ApiError` at all) falls back to
 * `errors.generic` so the UI never leaks unhandled error internals.
 */
export function authErrorMessageKey(error: unknown): string {
  if (error instanceof ApiError && error.code !== undefined && AUTH_ERROR_CODES.has(error.code)) {
    return `errors.auth.${error.code}`;
  }
  return 'errors.generic';
}

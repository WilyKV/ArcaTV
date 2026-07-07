/**
 * RED phase — T2 (Module C, front, auth screens).
 *
 * Production code under test does not exist yet:
 *   - src/lib/errors/error-messages.ts (authErrorMessageKey)
 *
 * `authErrorMessageKey` is the single source of truth used by both
 * RegisterPage and LoginPage to turn an `ApiError` (thrown by `useAuth().login`
 * / `useAuth().register`) into an i18n key. It is a pure function so it is
 * tested directly here, without any React rendering — the pages only need to
 * call `t(authErrorMessageKey(error))`.
 *
 * We build real `ApiError` instances via `createProblemDetails` (from
 * `@bingelog/shared`) rather than hand-rolling problem objects, matching the
 * existing convention in tests/lib/api/errors.spec.ts and
 * tests/context/auth-context.spec.tsx.
 */
import { describe, expect, it } from 'vitest';

import { AuthErrorCode, createProblemDetails, type ProblemDetails } from '@bingelog/shared';

import { ApiError } from '../../../src/lib/api/errors.js';
import { authErrorMessageKey } from '../../../src/lib/errors/error-messages.js';

describe('authErrorMessageKey', () => {
  it('should return errors.auth.EMAIL_ALREADY_EXISTS when the ApiError code is EMAIL_ALREADY_EXISTS', () => {
    const error = new ApiError(
      createProblemDetails({ title: 'Email already exists', status: 409, code: AuthErrorCode.EMAIL_ALREADY_EXISTS }),
    );

    expect(authErrorMessageKey(error)).toBe('errors.auth.EMAIL_ALREADY_EXISTS');
  });

  it('should return errors.auth.INVALID_CREDENTIALS when the ApiError code is INVALID_CREDENTIALS', () => {
    const error = new ApiError(
      createProblemDetails({ title: 'Invalid credentials', status: 401, code: AuthErrorCode.INVALID_CREDENTIALS }),
    );

    expect(authErrorMessageKey(error)).toBe('errors.auth.INVALID_CREDENTIALS');
  });

  it('should return errors.auth.ACCOUNT_LOCKED when the ApiError code is ACCOUNT_LOCKED', () => {
    const error = new ApiError(
      createProblemDetails({ title: 'Account locked', status: 423, code: AuthErrorCode.ACCOUNT_LOCKED }),
    );

    expect(authErrorMessageKey(error)).toBe('errors.auth.ACCOUNT_LOCKED');
  });

  it('should return errors.generic when the ApiError has no code at all', () => {
    const error = new ApiError(createProblemDetails({ title: 'Server error', status: 500 }));

    expect(authErrorMessageKey(error)).toBe('errors.generic');
  });

  it('should return errors.generic when the ApiError code is not a recognised AuthErrorCode', () => {
    const problem: ProblemDetails = {
      ...createProblemDetails({ title: 'Something odd', status: 400 }),
      code: 'SOME_UNRECOGNISED_CODE',
    };
    const error = new ApiError(problem);

    expect(authErrorMessageKey(error)).toBe('errors.generic');
  });

  it('should return errors.generic when the error is a plain Error rather than an ApiError', () => {
    const error = new Error('network exploded');

    expect(authErrorMessageKey(error)).toBe('errors.generic');
  });

  it('should return errors.generic when the error is not an Error at all (string)', () => {
    expect(authErrorMessageKey('boom')).toBe('errors.generic');
  });

  it('should return errors.generic when the error is null or undefined', () => {
    expect(authErrorMessageKey(null)).toBe('errors.generic');
    expect(authErrorMessageKey(undefined)).toBe('errors.generic');
  });
});

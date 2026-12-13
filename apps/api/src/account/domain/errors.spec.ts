import { describe, expect, it } from '@jest/globals';

import {
  AccountLockedError,
  EmailAlreadyExistsError,
  EmailNotAllowedError,
  InvalidCredentialsError,
  RefreshTokenInvalidError,
  RefreshTokenReusedError,
} from './errors.js';

/**
 * These domain error classes are the vocabulary use-cases throw and the
 * interface layer (controller/exception filter) maps to problem+json
 * responses (see packages/shared's `AuthErrorCode`). Testing them in
 * isolation locks in two security-relevant properties from InitialPrompt.md
 * §10: (1) a stable machine-readable `code` matching `AuthErrorCode`, and
 * (2) messages that never embed caller-supplied input (no email/password
 * reflected back), which is what makes anti-enumeration possible upstream.
 */
describe('account domain errors', () => {
  it('EmailAlreadyExistsError carries the EMAIL_ALREADY_EXISTS code without leaking an email in its message', () => {
    const error = new EmailAlreadyExistsError();

    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('EMAIL_ALREADY_EXISTS');
    expect(error.message).not.toMatch(/@/);
  });

  it('InvalidCredentialsError carries the INVALID_CREDENTIALS code and a generic, non-empty message', () => {
    const error = new InvalidCredentialsError();

    expect(error.code).toBe('INVALID_CREDENTIALS');
    expect(error.message.length).toBeGreaterThan(0);
  });

  it('InvalidCredentialsError always produces the exact same message regardless of why it was thrown (anti-enumeration)', () => {
    // The use-case must be able to construct this error identically whether
    // the account doesn't exist or the password was wrong — there must be no
    // constructor parameter that could make the two paths diverge.
    const unknownUser = new InvalidCredentialsError();
    const wrongPassword = new InvalidCredentialsError();

    expect(unknownUser.message).toBe(wrongPassword.message);
  });

  it('AccountLockedError carries the ACCOUNT_LOCKED code', () => {
    expect(new AccountLockedError().code).toBe('ACCOUNT_LOCKED');
  });

  it('RefreshTokenInvalidError carries the REFRESH_TOKEN_INVALID code', () => {
    expect(new RefreshTokenInvalidError().code).toBe('REFRESH_TOKEN_INVALID');
  });

  it('RefreshTokenReusedError carries the REFRESH_TOKEN_REUSED code and exposes the compromised familyId', () => {
    const error = new RefreshTokenReusedError('family-42');

    expect(error.code).toBe('REFRESH_TOKEN_REUSED');
    expect(error.familyId).toBe('family-42');
  });

  /**
   * RED phase (bêta fermée allowlist, CLAUDE.md "Priorités" §2 Sécurité):
   * `EmailNotAllowedError` does not exist yet in ./errors.ts, so this import
   * (and every test below) currently fails — the expected Red signal.
   * Constructor takes no caller-supplied input, same anti-PII-leak
   * convention as every other error in this file (InitialPrompt.md §10):
   * the allowlist itself must never be revealed via an error message.
   */
  it('EmailNotAllowedError carries the EMAIL_NOT_ALLOWED code without leaking an email in its message', () => {
    const error = new EmailNotAllowedError();

    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('EMAIL_NOT_ALLOWED');
    expect(error.message).not.toMatch(/@/);
  });

  it('EmailNotAllowedError always produces the exact same message regardless of the rejected email (anti-enumeration)', () => {
    const first = new EmailNotAllowedError();
    const second = new EmailNotAllowedError();

    expect(first.message).toBe(second.message);
  });
});

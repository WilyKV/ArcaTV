import { z } from 'zod';

/**
 * Stable, machine-readable error codes for the `account` (auth) module,
 * surfaced as the `code` field of the RFC 7807 problem+json body (see
 * ../errors/problem-details.ts). Kept as a shared contract so apps/web can
 * branch on a specific failure without parsing human-readable `detail`
 * strings, and so apps/api's tests/use-cases have a single source of truth
 * for these codes (InitialPrompt.md §9/§10).
 */
export const AuthErrorCode = {
  /** Registration attempted with an email that already has an account. */
  EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',
  /**
   * Login rejected — deliberately the *same* code/detail whether the email
   * is unknown or the password is wrong (anti-enumeration, InitialPrompt.md
   * §10).
   */
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  /** Too many failed login attempts; account temporarily locked. */
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  /** Refresh token unknown, malformed, or past its expiry. */
  REFRESH_TOKEN_INVALID: 'REFRESH_TOKEN_INVALID',
  /**
   * A refresh token that was already rotated (consumed) got presented again
   * — a signal of possible token theft. The whole token family is revoked.
   */
  REFRESH_TOKEN_REUSED: 'REFRESH_TOKEN_REUSED',
  /**
   * A cryptographically-valid access token references a user that no
   * longer exists (e.g. soft-deleted after the token was issued). Treated
   * as "not authenticated" rather than "not found" — no more information is
   * revealed than any other authentication failure (anti-enumeration,
   * InitialPrompt.md §10).
   */
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  /**
   * Registration or login attempted with an email not present in the
   * closed-beta allowlist (`AUTH_ALLOWED_EMAILS`). Registration reports this
   * outright (403); login instead reports the anti-enumeration
   * `INVALID_CREDENTIALS` code (never this one) so a non-invited visitor
   * cannot distinguish it from an unknown email or wrong password.
   */
  EMAIL_NOT_ALLOWED: 'EMAIL_NOT_ALLOWED',
  /**
   * Password was correct but the account has 2FA enabled and no (or no valid
   * yet) TOTP code was supplied. The client re-submits the login with `totp`.
   * 401 — distinct code so the UI knows to prompt for the code rather than
   * treating it as a wrong password.
   */
  TWO_FACTOR_REQUIRED: 'TWO_FACTOR_REQUIRED',
  /** A supplied TOTP code was wrong/expired. 401. */
  TWO_FACTOR_INVALID: 'TWO_FACTOR_INVALID',
} as const;

export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];

export const authErrorCodeSchema = z.nativeEnum(AuthErrorCode);

import { AuthErrorCode } from '@arcatv/shared';

/**
 * Domain error vocabulary for the `account` (auth) module. Each class carries
 * a stable, machine-readable `code` matching `AuthErrorCode` (packages/shared)
 * so the interface layer can map it to the right HTTP status/problem+json
 * body without string-matching messages. Constructors deliberately take no
 * caller-supplied input (no email/password) so messages never leak PII and
 * anti-enumeration errors are byte-for-byte identical regardless of cause
 * (InitialPrompt.md §10).
 */

export class EmailAlreadyExistsError extends Error {
  readonly code = AuthErrorCode.EMAIL_ALREADY_EXISTS;

  constructor() {
    super('An account already exists for this email address.');
    this.name = 'EmailAlreadyExistsError';
  }
}

export class InvalidCredentialsError extends Error {
  readonly code = AuthErrorCode.INVALID_CREDENTIALS;

  constructor() {
    super('Invalid email or password.');
    this.name = 'InvalidCredentialsError';
  }
}

export class AccountLockedError extends Error {
  readonly code = AuthErrorCode.ACCOUNT_LOCKED;

  constructor() {
    super('This account is temporarily locked due to too many failed login attempts.');
    this.name = 'AccountLockedError';
  }
}

export class RefreshTokenInvalidError extends Error {
  readonly code = AuthErrorCode.REFRESH_TOKEN_INVALID;

  constructor() {
    super('The refresh token is invalid, unknown, or has expired.');
    this.name = 'RefreshTokenInvalidError';
  }
}

export class RefreshTokenReusedError extends Error {
  readonly code = AuthErrorCode.REFRESH_TOKEN_REUSED;

  constructor(readonly familyId: string) {
    super('This refresh token was already used; the token family has been revoked.');
    this.name = 'RefreshTokenReusedError';
  }
}

export class EmailNotAllowedError extends Error {
  readonly code = AuthErrorCode.EMAIL_NOT_ALLOWED;

  constructor() {
    super('This email address is not part of the closed beta.');
    this.name = 'EmailNotAllowedError';
  }
}

export class UserNotFoundError extends Error {
  readonly code = AuthErrorCode.USER_NOT_FOUND;

  constructor() {
    super('No user was found for the given identifier.');
    this.name = 'UserNotFoundError';
  }
}

export class TwoFactorRequiredError extends Error {
  readonly code = AuthErrorCode.TWO_FACTOR_REQUIRED;

  constructor() {
    super('A two-factor authentication code is required.');
    this.name = 'TwoFactorRequiredError';
  }
}

export class InvalidTwoFactorCodeError extends Error {
  readonly code = AuthErrorCode.TWO_FACTOR_INVALID;

  constructor() {
    super('The two-factor authentication code is invalid or has expired.');
    this.name = 'InvalidTwoFactorCodeError';
  }
}

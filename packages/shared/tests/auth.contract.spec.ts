import { describe, expect, it } from 'vitest';

import {
  accessTokenResponseSchema,
  deleteAccountRequestSchema,
  emailSchema,
  loginRequestSchema,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  meResponseSchema,
  passwordSchema,
  registerRequestSchema,
  registerResponseSchema,
} from '../src/contracts/auth.contract.js';

const STRONG_PASSWORD = 'Correct-Horse9!';

describe('emailSchema', () => {
  it('accepts a well-formed address and normalizes case/whitespace', () => {
    const result = emailSchema.safeParse('  Jane.Doe@Example.COM  ');

    expect(result.success).toBe(true);
    expect(result.success && result.data).toBe('jane.doe@example.com');
  });

  it.each(['not-an-email', 'missing-domain@', '@missing-local.com', ''])(
    'rejects the malformed address %j',
    (value) => {
      expect(emailSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('passwordSchema (strong password policy)', () => {
  it('accepts a password meeting the length and character-class requirements', () => {
    expect(passwordSchema.safeParse(STRONG_PASSWORD).success).toBe(true);
  });

  it(`rejects a password shorter than ${MIN_PASSWORD_LENGTH} characters`, () => {
    expect(passwordSchema.safeParse('Ab1!Ab1!').success).toBe(false);
  });

  it(`rejects a password longer than ${MAX_PASSWORD_LENGTH} characters`, () => {
    const tooLong = `Aa1!${'x'.repeat(MAX_PASSWORD_LENGTH)}`;
    expect(passwordSchema.safeParse(tooLong).success).toBe(false);
  });

  it('rejects a password with no uppercase letter', () => {
    expect(passwordSchema.safeParse('correct-horse-9!').success).toBe(false);
  });

  it('rejects a password with no lowercase letter', () => {
    expect(passwordSchema.safeParse('CORRECT-HORSE-9!').success).toBe(false);
  });

  it('rejects a password with no digit', () => {
    expect(passwordSchema.safeParse('Correct-Horse-Battery!').success).toBe(false);
  });

  it('rejects a password with no special character', () => {
    expect(passwordSchema.safeParse('CorrectHorseBattery9').success).toBe(false);
  });

  it('rejects a long but low-entropy all-lowercase password purely on character-class grounds', () => {
    expect(passwordSchema.safeParse('passwordpasswordpassword').success).toBe(false);
  });
});

describe('registerRequestSchema', () => {
  const validPayload = {
    email: 'new-user@arcatv.test',
    password: STRONG_PASSWORD,
    displayName: 'Jane Doe',
  };

  it('accepts a well-formed registration payload', () => {
    expect(registerRequestSchema.safeParse(validPayload).success).toBe(true);
  });

  it('rejects a weak password', () => {
    const result = registerRequestSchema.safeParse({ ...validPayload, password: 'weak' });
    expect(result.success).toBe(false);
  });

  it('rejects an invalid email', () => {
    const result = registerRequestSchema.safeParse({ ...validPayload, email: 'not-an-email' });
    expect(result.success).toBe(false);
  });

  it('rejects a payload carrying unexpected extra fields (e.g. a client-supplied role)', () => {
    const result = registerRequestSchema.safeParse({ ...validPayload, role: 'admin' });
    expect(result.success).toBe(false);
  });
});

describe('registerResponseSchema', () => {
  const validResponse = {
    id: '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e',
    email: 'new-user@arcatv.test',
    displayName: 'Jane Doe',
    createdAt: '2026-07-05T12:00:00.000Z',
  };

  it('accepts the public shape of a freshly created account', () => {
    expect(registerResponseSchema.safeParse(validResponse).success).toBe(true);
  });

  it('rejects a payload leaking a passwordHash field', () => {
    const result = registerResponseSchema.safeParse({
      ...validResponse,
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$...',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a payload leaking a raw password field', () => {
    const result = registerResponseSchema.safeParse({
      ...validResponse,
      password: STRONG_PASSWORD,
    });

    expect(result.success).toBe(false);
  });
});

describe('loginRequestSchema', () => {
  it('accepts any non-empty password (strength is only enforced at registration time)', () => {
    const result = loginRequestSchema.safeParse({
      email: 'existing-user@arcatv.test',
      password: 'whatever-was-set-before-the-policy-existed',
    });

    expect(result.success).toBe(true);
  });

  it('rejects an empty password', () => {
    const result = loginRequestSchema.safeParse({
      email: 'existing-user@arcatv.test',
      password: '',
    });

    expect(result.success).toBe(false);
  });
});

describe('accessTokenResponseSchema', () => {
  const validResponse = {
    accessToken: 'header.payload.signature',
    tokenType: 'Bearer',
    expiresIn: 900,
  };

  it('accepts a well-formed access token envelope', () => {
    expect(accessTokenResponseSchema.safeParse(validResponse).success).toBe(true);
  });

  it('rejects a tokenType other than "Bearer"', () => {
    const result = accessTokenResponseSchema.safeParse({ ...validResponse, tokenType: 'Basic' });
    expect(result.success).toBe(false);
  });

  it('rejects a non-positive expiresIn', () => {
    const result = accessTokenResponseSchema.safeParse({ ...validResponse, expiresIn: 0 });
    expect(result.success).toBe(false);
  });

  it('rejects a payload leaking the refresh token in the response body', () => {
    const result = accessTokenResponseSchema.safeParse({
      ...validResponse,
      refreshToken: 'should-only-ever-live-in-an-httpOnly-cookie',
    });

    expect(result.success).toBe(false);
  });
});

/**
 * Response contract for GET /api/v1/auth/me (Module C, tranche T0). Same
 * public shape as registerResponseSchema — `PublicUser`
 * (apps/api/src/account/domain/public-user.ts): `{ id, email, displayName,
 * createdAt }` — since both endpoints hand back exactly the account's public
 * representation, never anything sensitive (passwordHash, failedAttempts,
 * lockedUntil, ...). Deliberately `.strict()` for the same regression-guard
 * reason as registerResponseSchema: a future change accidentally spreading a
 * raw Prisma `User` row into the response fails validation instead of
 * leaking a field silently.
 */
describe('meResponseSchema', () => {
  const validResponse = {
    id: '018f5e3a-9c3e-7c3a-9c3e-9c3e9c3e9c3e',
    email: 'existing-user@arcatv.test',
    displayName: 'Jane Doe',
    createdAt: '2026-07-05T12:00:00.000Z',
    cloudEnabled: false,
    isAdmin: false,
    twoFactorEnabled: false,
  };

  it('accepts the public shape of the currently authenticated user', () => {
    expect(meResponseSchema.safeParse(validResponse).success).toBe(true);
  });

  it('rejects a payload missing the cloudEnabled field', () => {
    const { cloudEnabled: _cloudEnabled, ...rest } = validResponse;
    expect(meResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a non-boolean cloudEnabled', () => {
    expect(meResponseSchema.safeParse({ ...validResponse, cloudEnabled: 'yes' }).success).toBe(false);
  });

  it('rejects a payload missing the isAdmin field', () => {
    const { isAdmin: _isAdmin, ...rest } = validResponse;
    expect(meResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a non-boolean isAdmin', () => {
    expect(meResponseSchema.safeParse({ ...validResponse, isAdmin: 'yes' }).success).toBe(false);
  });

  it('rejects a payload missing the id field', () => {
    const { id: _id, ...rest } = validResponse;
    expect(meResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a payload missing the email field', () => {
    const { email: _email, ...rest } = validResponse;
    expect(meResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a payload missing the displayName field', () => {
    const { displayName: _displayName, ...rest } = validResponse;
    expect(meResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a payload missing the createdAt field', () => {
    const { createdAt: _createdAt, ...rest } = validResponse;
    expect(meResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a non-uuid id', () => {
    const result = meResponseSchema.safeParse({ ...validResponse, id: 'not-a-uuid' });
    expect(result.success).toBe(false);
  });

  it('rejects an invalid email', () => {
    const result = meResponseSchema.safeParse({ ...validResponse, email: 'not-an-email' });
    expect(result.success).toBe(false);
  });

  it('rejects a payload carrying an unexpected extra key (.strict())', () => {
    const result = meResponseSchema.safeParse({ ...validResponse, role: 'admin' });
    expect(result.success).toBe(false);
  });

  it('rejects a payload leaking a passwordHash field', () => {
    const result = meResponseSchema.safeParse({
      ...validResponse,
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$...',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a payload leaking a failedAttempts/lockedUntil field', () => {
    const result = meResponseSchema.safeParse({
      ...validResponse,
      failedAttempts: 0,
      lockedUntil: null,
    });

    expect(result.success).toBe(false);
  });
});

/**
 * Request contract for DELETE /api/v1/auth/me (Module D / RGPD, tranche D1
 * — right to erasure). Deliberately requires only the *presence* of a
 * non-empty password, exactly like loginRequestSchema: this schema's only
 * job is "the caller typed something to re-confirm identity", never a
 * strength check — an existing (possibly pre-policy, low-entropy) password
 * must still be accepted here, since the real verification happens against
 * the stored hash in DeleteAccountUseCase, not in zod. `.strict()` for the
 * same regression-guard reason as every other request schema in this file:
 * a stray extra field (e.g. a client-supplied `confirm` flag or `userId`)
 * must fail validation instead of being silently ignored.
 */
describe('deleteAccountRequestSchema', () => {
  it('accepts a payload carrying a non-empty password', () => {
    const result = deleteAccountRequestSchema.safeParse({ password: 'x' });

    expect(result.success).toBe(true);
  });

  it('accepts a low-entropy, pre-policy password (no strength check here — only presence is required)', () => {
    const result = deleteAccountRequestSchema.safeParse({ password: 'legacy-weak-password' });

    expect(result.success).toBe(true);
  });

  it('rejects an empty password', () => {
    const result = deleteAccountRequestSchema.safeParse({ password: '' });

    expect(result.success).toBe(false);
  });

  it('rejects a payload missing the password field entirely', () => {
    const result = deleteAccountRequestSchema.safeParse({});

    expect(result.success).toBe(false);
  });

  it('rejects a non-string password', () => {
    const result = deleteAccountRequestSchema.safeParse({ password: 12345 });

    expect(result.success).toBe(false);
  });

  it('rejects a payload carrying an unexpected extra key (.strict()), e.g. a client-supplied confirm flag', () => {
    const result = deleteAccountRequestSchema.safeParse({ password: 'x', confirm: true });

    expect(result.success).toBe(false);
  });

  it('rejects a payload carrying a stray userId (IDOR guard: the target user always comes from the access token, never the body)', () => {
    const result = deleteAccountRequestSchema.safeParse({
      password: 'x',
      userId: 'someone-elses-id',
    });

    expect(result.success).toBe(false);
  });
});

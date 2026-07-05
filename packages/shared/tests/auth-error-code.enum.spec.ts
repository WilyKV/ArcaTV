import { describe, expect, it } from 'vitest';

import { AuthErrorCode, authErrorCodeSchema } from '../src/enums/auth-error-code.enum.js';

describe('authErrorCodeSchema', () => {
  it.each(Object.values(AuthErrorCode))('accepts the "%s" member', (value) => {
    expect(authErrorCodeSchema.safeParse(value).success).toBe(true);
  });

  it('rejects a code that is not part of the account/auth error contract', () => {
    expect(authErrorCodeSchema.safeParse('SOMETHING_ELSE').success).toBe(false);
  });

  it('rejects a lowercase variant of a valid code (case-sensitive)', () => {
    expect(authErrorCodeSchema.safeParse('invalid_credentials').success).toBe(false);
  });
});

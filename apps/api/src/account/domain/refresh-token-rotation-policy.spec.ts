import { describe, expect, it } from '@jest/globals';

import {
  RefreshTokenRotationPolicy,
  type RefreshTokenRecord,
} from './refresh-token-rotation-policy.js';

/**
 * Pure decision logic for refresh-token rotation/reuse-detection — no I/O.
 * The application layer loads the `RefreshTokenRecord` (by tokenHash) and
 * acts on the returned decision (persist the new token, revoke the old one,
 * revoke the whole family, etc.); this policy only decides *what* should
 * happen (InitialPrompt.md §10 "rotation des refresh tokens").
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   interface RefreshTokenRecord {
 *     id: string;
 *     familyId: string;
 *     tokenHash: string;
 *     expiresAt: Date;
 *     revokedAt: Date | null;
 *     replacedByTokenId: string | null;
 *   }
 *
 *   type RefreshTokenRotationDecision =
 *     | { outcome: 'rotate'; token: RefreshTokenRecord }
 *     | { outcome: 'reuse-detected'; familyId: string }
 *     | { outcome: 'invalid' }
 *     | { outcome: 'expired' };
 *
 *   class RefreshTokenRotationPolicy {
 *     evaluate(storedToken: RefreshTokenRecord | null, now: Date): RefreshTokenRotationDecision;
 *   }
 */

const NOW = new Date('2026-07-05T12:00:00.000Z');

function record(overrides: Partial<RefreshTokenRecord> = {}): RefreshTokenRecord {
  return {
    id: 'token-1',
    sessionVersion: 0,
    familyId: 'family-1',
    tokenHash: 'hash-1',
    expiresAt: new Date(NOW.getTime() + 60_000),
    revokedAt: null,
    replacedByTokenId: null,
    ...overrides,
  };
}

describe('RefreshTokenRotationPolicy', () => {
  const policy = new RefreshTokenRotationPolicy();

  it('should decide "invalid" when no matching token record exists', () => {
    expect(policy.evaluate(null, NOW)).toEqual({ outcome: 'invalid' });
  });

  it('should decide "expired" when the token record is past its expiresAt and was never consumed', () => {
    const expired = record({ expiresAt: new Date(NOW.getTime() - 1) });

    expect(policy.evaluate(expired, NOW)).toEqual({ outcome: 'expired' });
  });

  it('should decide "rotate" and return the token when it is fresh, unexpired and unrevoked', () => {
    const fresh = record();

    expect(policy.evaluate(fresh, NOW)).toEqual({ outcome: 'rotate', token: fresh });
  });

  it('should decide "reuse-detected" with the family id when the token was already revoked (replay of a rotated token)', () => {
    const alreadyRotated = record({
      revokedAt: new Date(NOW.getTime() - 1000),
      replacedByTokenId: 'token-2',
      familyId: 'family-42',
    });

    expect(policy.evaluate(alreadyRotated, NOW)).toEqual({
      outcome: 'reuse-detected',
      familyId: 'family-42',
    });
  });

  it('should decide "reuse-detected" even for an expired token if it was already revoked (revocation takes priority over expiry)', () => {
    const revokedAndExpired = record({
      revokedAt: new Date(NOW.getTime() - 1000),
      expiresAt: new Date(NOW.getTime() - 500),
      familyId: 'family-7',
    });

    expect(policy.evaluate(revokedAndExpired, NOW)).toEqual({
      outcome: 'reuse-detected',
      familyId: 'family-7',
    });
  });
});

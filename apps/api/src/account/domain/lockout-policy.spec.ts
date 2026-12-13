import { describe, expect, it } from '@jest/globals';

import { LockoutPolicy, type LockoutState } from './lockout-policy.js';

/**
 * Pure domain policy — no I/O, no Prisma, no clock singleton: `now` is
 * always passed in explicitly so the policy stays fully deterministic under
 * test. Encodes InitialPrompt.md §10 ("verrouillage après échecs").
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   interface LockoutState { failedAttempts: number; lockedUntil: Date | null }
 *
 *   class LockoutPolicy {
 *     constructor(config: { maxFailedAttempts: number; lockoutDurationMs: number });
 *     isLocked(state: LockoutState, now: Date): boolean;
 *     registerFailedAttempt(state: LockoutState, now: Date): LockoutState;
 *     registerSuccessfulAttempt(state: LockoutState, now: Date): LockoutState;
 *   }
 */

const NOW = new Date('2026-07-05T12:00:00.000Z');
const INITIAL_STATE: LockoutState = { failedAttempts: 0, lockedUntil: null };

function policy(): LockoutPolicy {
  return new LockoutPolicy({ maxFailedAttempts: 5, lockoutDurationMs: 15 * 60 * 1000 });
}

describe('LockoutPolicy', () => {
  describe('isLocked', () => {
    it('should report unlocked when the account has no failed attempts', () => {
      expect(policy().isLocked(INITIAL_STATE, NOW)).toBe(false);
    });

    it('should report unlocked when lockedUntil is in the past', () => {
      const state: LockoutState = {
        failedAttempts: 5,
        lockedUntil: new Date(NOW.getTime() - 1),
      };

      expect(policy().isLocked(state, NOW)).toBe(false);
    });

    it('should report locked when lockedUntil is in the future', () => {
      const state: LockoutState = {
        failedAttempts: 5,
        lockedUntil: new Date(NOW.getTime() + 1000),
      };

      expect(policy().isLocked(state, NOW)).toBe(true);
    });

    it('should report locked when lockedUntil is exactly now (boundary is inclusive of the lock)', () => {
      const state: LockoutState = { failedAttempts: 5, lockedUntil: NOW };

      expect(policy().isLocked(state, NOW)).toBe(true);
    });
  });

  describe('registerFailedAttempt', () => {
    it('should increment failedAttempts without locking when under the threshold', () => {
      const next = policy().registerFailedAttempt(INITIAL_STATE, NOW);

      expect(next.failedAttempts).toBe(1);
      expect(next.lockedUntil).toBeNull();
    });

    it('should lock the account for lockoutDurationMs once maxFailedAttempts is reached', () => {
      const state: LockoutState = { failedAttempts: 4, lockedUntil: null };

      const next = policy().registerFailedAttempt(state, NOW);

      expect(next.failedAttempts).toBe(5);
      expect(next.lockedUntil).toEqual(new Date(NOW.getTime() + 15 * 60 * 1000));
    });

    it('should keep the account locked and refresh the lock window when a failed attempt is registered while already locked', () => {
      const alreadyLocked: LockoutState = {
        failedAttempts: 5,
        lockedUntil: new Date(NOW.getTime() + 5000),
      };

      const next = policy().registerFailedAttempt(alreadyLocked, NOW);

      expect(next.failedAttempts).toBe(6);
      expect(next.lockedUntil).toEqual(new Date(NOW.getTime() + 15 * 60 * 1000));
    });
  });

  describe('registerSuccessfulAttempt', () => {
    it('should reset failedAttempts and clear lockedUntil after a successful login', () => {
      const state: LockoutState = { failedAttempts: 3, lockedUntil: null };

      const next = policy().registerSuccessfulAttempt(state, NOW);

      expect(next).toEqual({ failedAttempts: 0, lockedUntil: null });
    });
  });
});

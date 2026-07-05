/**
 * Pure brute-force lockout policy (InitialPrompt.md §10). No I/O, no clock
 * singleton — `now` is always passed in explicitly so callers (and tests)
 * stay fully deterministic.
 */
export interface LockoutState {
  failedAttempts: number;
  lockedUntil: Date | null;
}

export interface LockoutPolicyConfig {
  maxFailedAttempts: number;
  lockoutDurationMs: number;
}

export class LockoutPolicy {
  constructor(private readonly config: LockoutPolicyConfig) {}

  isLocked(state: LockoutState, now: Date): boolean {
    return state.lockedUntil !== null && state.lockedUntil.getTime() >= now.getTime();
  }

  registerFailedAttempt(state: LockoutState, now: Date): LockoutState {
    const failedAttempts = state.failedAttempts + 1;
    const shouldLock = failedAttempts >= this.config.maxFailedAttempts;

    return {
      failedAttempts,
      lockedUntil: shouldLock ? new Date(now.getTime() + this.config.lockoutDurationMs) : null,
    };
  }

  registerSuccessfulAttempt(_state: LockoutState, _now: Date): LockoutState {
    return { failedAttempts: 0, lockedUntil: null };
  }
}

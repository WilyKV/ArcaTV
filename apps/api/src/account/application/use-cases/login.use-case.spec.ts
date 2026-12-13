import { describe, expect, it, jest } from '@jest/globals';

import {
  AccountLockedError,
  InvalidCredentialsError,
  InvalidTwoFactorCodeError,
  TwoFactorRequiredError,
} from '../../domain/errors.js';
import { EmailAllowlistPolicy } from '../../domain/email-allowlist-policy.js';
import { LoginUseCase } from './login.use-case.js';

/**
 * Pure use-case unit test with mocked ports (InitialPrompt.md §10:
 * verrouillage après échecs + anti-énumération). Documents the expected
 * contract for the (not-yet-written) production code:
 *
 *   interface UserAccountRecord {
 *     id: string; email: string; passwordHash: string;
 *     failedAttempts: number; lockedUntil: Date | null;
 *   }
 *   interface UserRepositoryPort {
 *     findByEmail(email: string): Promise<UserAccountRecord | null>;
 *     // Hardening (InitialPrompt.md §10): the failure counter must be bumped
 *     // via a single ATOMIC repository operation (e.g. a DB-side
 *     // `failedLoginCount = failedLoginCount + 1` update), never by reading
 *     // the current count in the use-case and writing back a pre-computed
 *     // value — that read-modify-write shape silently loses increments when
 *     // two failed logins race concurrently.
 *     incrementFailedAttempts(userId: string, now: Date): Promise<{ failedAttempts: number; lockedUntil: Date | null }>;
 *     updateLockoutState(userId: string, state: { failedAttempts: number; lockedUntil: Date | null }): Promise<void>;
 *   }
 *   interface PasswordHasherPort { verify(hash: string, plain: string): Promise<boolean> }
 *   // Hardening (InitialPrompt.md §10, anti-timing-enumeration): verify()
 *   // must be called against a constant decoy hash even when the email is
 *   // unknown, so "no such account" and "wrong password" take the same time.
 *   interface RefreshTokenHasherPort { hash(token: string): string }
 *   interface RefreshTokenRepositoryPort {
 *     create(input: { userId: string; familyId: string; tokenHash: string; expiresAt: Date }): Promise<{ id: string }>;
 *   }
 *   interface TokenServicePort {
 *     signAccessToken(userId: string): { token: string; expiresIn: number };
 *     generateRefreshToken(): { token: string; expiresAt: Date };
 *   }
 *   interface ClockPort { now(): Date }
 *
 *   class LoginUseCase {
 *     constructor(deps: {
 *       userRepository: UserRepositoryPort;
 *       passwordHasher: PasswordHasherPort;
 *       refreshTokenHasher: RefreshTokenHasherPort;
 *       refreshTokenRepository: RefreshTokenRepositoryPort;
 *       tokenService: TokenServicePort;
 *       clock: ClockPort;
 *       lockout: { maxFailedAttempts: number; lockoutDurationMs: number };
 *     });
 *     execute(input: { email: string; password: string }): Promise<{
 *       accessToken: string; expiresIn: number; refreshToken: string;
 *     }>;
 *   }
 *
 * RED phase addition (bêta fermée allowlist, CLAUDE.md "Priorités" §2
 * Sécurité): `LoginUseCaseDeps` does not have a `policy` field yet and
 * `../../domain/email-allowlist-policy.js` does not exist yet, so every test
 * below currently fails (import/compile error) — the expected Red signal.
 * Contract addition:
 *
 *   interface EmailAllowlistPolicyPort { isAllowed(email: string): boolean }
 *   LoginUseCaseDeps also gets: policy: EmailAllowlistPolicyPort;
 *
 * Anti-enumeration (InitialPrompt.md §10): an email rejected by the
 * allowlist must fail EXACTLY like an unknown email — same
 * InvalidCredentialsError, same decoy password-hasher call, and (per the
 * tests below) without ever reaching `userRepository.findByEmail` — so a
 * non-invited visitor cannot distinguish "you're not on the beta list" from
 * "no such account" from "wrong password", whether by error shape or by
 * timing.
 */

const NOW = new Date('2026-07-05T12:00:00.000Z');

interface UserAccountRecord {
  id: string;
  email: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil: Date | null;
  twoFactorEnabled: boolean;
  twoFactorSecret: string | null;
  sessionVersion: number;
}

function buildUser(overrides: Partial<UserAccountRecord> = {}): UserAccountRecord {
  return {
    id: 'user-1',
    email: 'jane@arcatv.test',
    passwordHash: 'hashed-password',
    failedAttempts: 0,
    lockedUntil: null,
    twoFactorEnabled: false,
    twoFactorSecret: null,
    sessionVersion: 0,
    ...overrides,
  };
}

/** Default TOTP verifier stub for deps: accepts nothing (overridden per 2FA test). */
const denyAllTotpVerifier = { verify: (): boolean => false };

/**
 * Defaults to "allow everyone" (equivalent to an empty allowlist / no
 * AUTH_ALLOWED_EMAILS configured — today's behavior), so every pre-existing
 * test below keeps working unchanged once `policy` becomes a required
 * dependency. `isAllowedOverride` lets allowlist-specific tests substitute a
 * restrictive predicate without touching the rest of the fixture.
 */
function createDeps(
  user: UserAccountRecord | null,
  isAllowedOverride?: (email: string) => boolean,
) {
  const policy = { isAllowed: jest.fn((email: string): boolean => isAllowedOverride?.(email) ?? true) };
  const userRepository = {
    findByEmail: jest.fn(
      (_email: string): Promise<UserAccountRecord | null> => Promise.resolve(user),
    ),
    // Atomic failure-counter increment (InitialPrompt.md §10 hardening): the
    // repository — not the use-case — owns computing the next count/lock
    // state, in a single DB round-trip. Default resolves to "one more than
    // whatever the fixture's initial failedAttempts was"; individual tests
    // override this per-scenario via `.mockResolvedValue(...)`.
    incrementFailedAttempts: jest.fn(
      (
        _userId: string,
        _now: Date,
      ): Promise<{ failedAttempts: number; lockedUntil: Date | null }> =>
        Promise.resolve({ failedAttempts: (user?.failedAttempts ?? 0) + 1, lockedUntil: null }),
    ),
    updateLockoutState: jest.fn(
      (_userId: string, _state: { failedAttempts: number; lockedUntil: Date | null }) =>
        Promise.resolve(undefined),
    ),
  };
  const passwordHasher = {
    verify: jest.fn(
      (_hash: string, _plain: string): Promise<boolean> => Promise.resolve(true),
    ),
  };
  const refreshTokenHasher = { hash: jest.fn((token: string): string => `hash(${token})`) };
  const refreshTokenRepository = {
    create: jest.fn(
      (_input: {
        userId: string;
        familyId: string;
        tokenHash: string;
        expiresAt: Date;
      }): Promise<{ id: string }> => Promise.resolve({ id: 'refresh-record-1' }),
    ),
  };
  const tokenService = {
    signAccessToken: jest.fn((_userId: string) => ({ token: 'access-token', expiresIn: 900 })),
    generateRefreshToken: jest.fn(() => ({
      token: 'raw-refresh-token',
      expiresAt: new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000),
    })),
  };
  const clock = { now: jest.fn((): Date => NOW) };
  // Injected (InitialPrompt.md §7 coherence): LoginUseCase no longer calls
  // node:crypto's randomUUID() inline, it asks this port instead — same
  // shape as `clock` being injected instead of `new Date()` being called
  // inline.
  const idGenerator = { generate: jest.fn((): string => 'generated-family-id') };

  return {
    userRepository,
    passwordHasher,
    refreshTokenHasher,
    refreshTokenRepository,
    tokenService,
    clock,
    idGenerator,
    policy,
    totpVerifier: denyAllTotpVerifier,
  };
}

function createUseCase(deps: ReturnType<typeof createDeps>) {
  return new LoginUseCase({
    ...deps,
    lockout: { maxFailedAttempts: 5, lockoutDurationMs: 15 * 60 * 1000 },
  });
}

/**
 * `mock.calls` is typed as `Array<Args>`, so under `noUncheckedIndexedAccess`
 * reading (and nested-destructuring) its first element is `Args | undefined`.
 * This guard narrows that away with an explicit failure message instead of
 * silently letting `createArg` be `undefined` (which optional chaining would
 * have done, weakening the assertions below).
 */
function firstCallArg(
  mockFn: ReturnType<typeof createDeps>['refreshTokenRepository']['create'],
): { userId: string; familyId: string; tokenHash: string; expiresAt: Date } {
  const [call] = mockFn.mock.calls;
  if (call === undefined) {
    throw new Error('Expected refreshTokenRepository.create to have been called at least once');
  }
  const [arg] = call;
  return arg;
}

describe('LoginUseCase', () => {
  it('issues an access token and a refresh token for valid credentials', async () => {
    const deps = createDeps(buildUser());
    const useCase = createUseCase(deps);

    const result = await useCase.execute({
      email: 'jane@arcatv.test',
      password: 'correct-password',
    });

    expect(deps.passwordHasher.verify).toHaveBeenCalledWith('hashed-password', 'correct-password');
    expect(result.accessToken).toBe('access-token');
    expect(result.expiresIn).toBe(900);
    expect(result.refreshToken).toBe('raw-refresh-token');
  });

  it('stores only the HASH of the refresh token, never the raw value', async () => {
    const deps = createDeps(buildUser());
    const useCase = createUseCase(deps);

    await useCase.execute({ email: 'jane@arcatv.test', password: 'correct-password' });

    expect(deps.refreshTokenRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ tokenHash: 'hash(raw-refresh-token)' }),
    );
    const createArg = firstCallArg(deps.refreshTokenRepository.create);
    expect(createArg.tokenHash).not.toBe('raw-refresh-token');
  });

  it('assigns a fresh, non-empty familyId to the refresh token issued at login', async () => {
    const deps = createDeps(buildUser());
    const useCase = createUseCase(deps);

    await useCase.execute({ email: 'jane@arcatv.test', password: 'correct-password' });

    const createArg = firstCallArg(deps.refreshTokenRepository.create);
    expect(typeof createArg.familyId).toBe('string');
    expect(createArg.familyId.length).toBeGreaterThan(0);
  });

  it('resets the failed-attempt counter on a successful login', async () => {
    const deps = createDeps(buildUser({ failedAttempts: 3 }));
    const useCase = createUseCase(deps);

    await useCase.execute({ email: 'jane@arcatv.test', password: 'correct-password' });

    expect(deps.userRepository.updateLockoutState).toHaveBeenCalledWith('user-1', {
      failedAttempts: 0,
      lockedUntil: null,
    });
  });

  it('rejects an unknown email with InvalidCredentialsError', async () => {
    const deps = createDeps(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ email: 'ghost@arcatv.test', password: 'whatever' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it('rejects a wrong password with InvalidCredentialsError', async () => {
    const deps = createDeps(buildUser());
    deps.passwordHasher.verify.mockResolvedValue(false);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ email: 'jane@arcatv.test', password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it('throws the exact same error for an unknown email and for a wrong password (anti-enumeration)', async () => {
    const unknownEmailDeps = createDeps(null);
    const wrongPasswordDeps = createDeps(buildUser());
    wrongPasswordDeps.passwordHasher.verify.mockResolvedValue(false);

    const [unknownEmailError, wrongPasswordError] = await Promise.all([
      createUseCase(unknownEmailDeps)
        .execute({ email: 'ghost@arcatv.test', password: 'whatever' })
        .catch((error: unknown) => error),
      createUseCase(wrongPasswordDeps)
        .execute({ email: 'jane@arcatv.test', password: 'wrong-password' })
        .catch((error: unknown) => error),
    ]);

    expect(unknownEmailError).toBeInstanceOf(InvalidCredentialsError);
    expect(wrongPasswordError).toBeInstanceOf(InvalidCredentialsError);
    expect((unknownEmailError as InvalidCredentialsError).message).toBe(
      (wrongPasswordError as InvalidCredentialsError).message,
    );
  });

  it('increments the failed-attempt counter via the atomic repository operation (not a stale read+write) on a wrong password', async () => {
    const deps = createDeps(buildUser({ failedAttempts: 2 }));
    deps.passwordHasher.verify.mockResolvedValue(false);
    deps.userRepository.incrementFailedAttempts.mockResolvedValue({
      failedAttempts: 3,
      lockedUntil: null,
    });
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ email: 'jane@arcatv.test', password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    expect(deps.userRepository.incrementFailedAttempts).toHaveBeenCalledWith('user-1', NOW);
  });

  it('locks the account once the atomically-incremented counter reaches the max failed attempts', async () => {
    const deps = createDeps(buildUser({ failedAttempts: 4 }));
    deps.passwordHasher.verify.mockResolvedValue(false);
    deps.userRepository.incrementFailedAttempts.mockResolvedValue({
      failedAttempts: 5,
      lockedUntil: new Date(NOW.getTime() + 15 * 60 * 1000),
    });
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ email: 'jane@arcatv.test', password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    expect(deps.userRepository.incrementFailedAttempts).toHaveBeenCalledWith('user-1', NOW);
  });

  it('never bumps the failure counter via a blind read-modify-write, on any wrong-password attempt (atomicity hardening, InitialPrompt.md §10)', async () => {
    const deps = createDeps(buildUser({ failedAttempts: 0 }));
    deps.passwordHasher.verify.mockResolvedValue(false);
    deps.userRepository.incrementFailedAttempts.mockResolvedValue({
      failedAttempts: 1,
      lockedUntil: null,
    });
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ email: 'jane@arcatv.test', password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    // `updateLockoutState` is a blind "set to this precomputed value" write.
    // Using it for failures is exactly the read-then-write shape that lets
    // two concurrent failed logins both read failedAttempts=N and both write
    // back N+1, silently losing one increment. The failure path must go
    // through the atomic `incrementFailedAttempts` operation instead, and
    // only that one.
    expect(deps.userRepository.updateLockoutState).not.toHaveBeenCalled();
    expect(deps.userRepository.incrementFailedAttempts).toHaveBeenCalledTimes(1);
  });

  it('still calls the password hasher (against a decoy hash) when the email is unknown, to equalize response timing (anti-timing-enumeration, InitialPrompt.md §10)', async () => {
    const deps = createDeps(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ email: 'ghost@arcatv.test', password: 'whatever' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    // Returning immediately for an unknown email (skipping the hash
    // comparison entirely) makes the "no such account" path measurably
    // faster than the "wrong password" path, letting an attacker enumerate
    // valid emails purely from response latency. A decoy verify() call
    // against a constant, non-secret dummy hash must run on this path too.
    expect(deps.passwordHasher.verify).toHaveBeenCalledTimes(1);
    expect(deps.passwordHasher.verify).toHaveBeenCalledWith(expect.any(String), 'whatever');
  });

  it('rejects with AccountLockedError, without even checking the password, while locked', async () => {
    const deps = createDeps(
      buildUser({ failedAttempts: 5, lockedUntil: new Date(NOW.getTime() + 60_000) }),
    );
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute({ email: 'jane@arcatv.test', password: 'correct-password' }),
    ).rejects.toBeInstanceOf(AccountLockedError);

    expect(deps.passwordHasher.verify).not.toHaveBeenCalled();
  });

  it('allows a login attempt again once the lock window has elapsed', async () => {
    const deps = createDeps(
      buildUser({ failedAttempts: 5, lockedUntil: new Date(NOW.getTime() - 1) }),
    );
    const useCase = createUseCase(deps);

    const result = await useCase.execute({
      email: 'jane@arcatv.test',
      password: 'correct-password',
    });

    expect(result.accessToken).toBe('access-token');
    expect(deps.passwordHasher.verify).toHaveBeenCalled();
  });

  describe('email allowlist (bêta fermée, CLAUDE.md "Priorités" §2 Sécurité)', () => {
    it('rejects a login attempt with InvalidCredentialsError when the email is not in the allowlist, exactly like an unknown email', async () => {
      const deps = createDeps(buildUser(), () => false);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ email: 'not-invited@arcatv.test', password: 'whatever' }),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);
    });

    it('never queries the user repository when the email is not in the allowlist (short-circuits before findByEmail)', async () => {
      const deps = createDeps(buildUser(), () => false);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ email: 'not-invited@arcatv.test', password: 'whatever' }),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);

      expect(deps.userRepository.findByEmail).not.toHaveBeenCalled();
    });

    it('still calls the decoy password verify when the email is not in the allowlist, to equalize timing with the unknown-email and wrong-password paths (anti-timing-enumeration)', async () => {
      const deps = createDeps(buildUser(), () => false);
      const useCase = createUseCase(deps);

      await expect(
        useCase.execute({ email: 'not-invited@arcatv.test', password: 'whatever' }),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);

      expect(deps.passwordHasher.verify).toHaveBeenCalledTimes(1);
      expect(deps.passwordHasher.verify).toHaveBeenCalledWith(expect.any(String), 'whatever');
    });

    it('produces the exact same InvalidCredentialsError message for an allowlist-rejected email as for an unknown email (anti-enumeration)', async () => {
      const notAllowedDeps = createDeps(buildUser(), () => false);
      const unknownEmailDeps = createDeps(null);

      const [notAllowedError, unknownEmailError] = await Promise.all([
        createUseCase(notAllowedDeps)
          .execute({ email: 'not-invited@arcatv.test', password: 'whatever' })
          .catch((error: unknown) => error),
        createUseCase(unknownEmailDeps)
          .execute({ email: 'ghost@arcatv.test', password: 'whatever' })
          .catch((error: unknown) => error),
      ]);

      expect(notAllowedError).toBeInstanceOf(InvalidCredentialsError);
      expect(unknownEmailError).toBeInstanceOf(InvalidCredentialsError);
      expect((notAllowedError as InvalidCredentialsError).message).toBe(
        (unknownEmailError as InvalidCredentialsError).message,
      );
    });

    it('allows login to proceed normally when the email is present in a restrictive allowlist', async () => {
      const deps = createDeps(buildUser(), (email) => email === 'jane@arcatv.test');
      const useCase = createUseCase(deps);

      const result = await useCase.execute({
        email: 'jane@arcatv.test',
        password: 'correct-password',
      });

      expect(result.accessToken).toBe('access-token');
      expect(deps.userRepository.findByEmail).toHaveBeenCalledWith('jane@arcatv.test');
    });

    it('allows login to proceed normally when the allowlist is empty (no restriction), using the real EmailAllowlistPolicy', async () => {
      const deps = createDeps(buildUser());
      const useCase = new LoginUseCase({
        ...deps,
        policy: new EmailAllowlistPolicy([]),
        lockout: { maxFailedAttempts: 5, lockoutDurationMs: 15 * 60 * 1000 },
      });

      const result = await useCase.execute({
        email: 'jane@arcatv.test',
        password: 'correct-password',
      });

      expect(result.accessToken).toBe('access-token');
    });
  });
});

describe('LoginUseCase — 2FA enforcement', () => {
  const twoFactorUser = () => buildUser({ twoFactorEnabled: true, twoFactorSecret: 'JBSWY3DPEHPK3PXP' });

  it('throws TwoFactorRequiredError when 2FA is on and no code is supplied (lockout untouched)', async () => {
    const deps = createDeps(twoFactorUser());
    const useCase = createUseCase(deps);

    await expect(useCase.execute({ email: 'jane@arcatv.test', password: 'correct-password' })).rejects.toBeInstanceOf(
      TwoFactorRequiredError,
    );
    expect(deps.userRepository.updateLockoutState).not.toHaveBeenCalled();
    expect(deps.userRepository.incrementFailedAttempts).not.toHaveBeenCalled();
  });

  it('throws InvalidTwoFactorCodeError and counts a failed attempt on a wrong code', async () => {
    const deps = createDeps(twoFactorUser());
    const useCase = createUseCase(deps); // denyAll verifier => code is invalid

    await expect(
      useCase.execute({ email: 'jane@arcatv.test', password: 'correct-password', totp: '000000' }),
    ).rejects.toBeInstanceOf(InvalidTwoFactorCodeError);
    expect(deps.userRepository.incrementFailedAttempts).toHaveBeenCalledTimes(1);
  });

  it('issues tokens when the supplied TOTP code is valid', async () => {
    const deps = createDeps(twoFactorUser());
    const useCase = new LoginUseCase({
      ...deps,
      totpVerifier: { verify: (): boolean => true },
      lockout: { maxFailedAttempts: 5, lockoutDurationMs: 15 * 60 * 1000 },
    });

    const result = await useCase.execute({ email: 'jane@arcatv.test', password: 'correct-password', totp: '123456' });
    expect(result.accessToken).toBe('access-token');
    expect(deps.userRepository.updateLockoutState).toHaveBeenCalledTimes(1);
  });
});

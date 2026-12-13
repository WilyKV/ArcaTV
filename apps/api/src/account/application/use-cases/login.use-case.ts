import {
  AccountLockedError,
  InvalidCredentialsError,
  InvalidTwoFactorCodeError,
  TwoFactorRequiredError,
} from '../../domain/errors.js';
import { LockoutPolicy, type LockoutPolicyConfig, type LockoutState } from '../../domain/lockout-policy.js';
import type { IdGeneratorPort as LoginIdGeneratorPort } from '../ports/id-generator.port.js';
import type { RefreshTokenHasherPort as LoginRefreshTokenHasherPort } from '../ports/refresh-token-hasher.port.js';

export interface LoginUserAccountRecord {
  id: string;
  email: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil: Date | null;
  twoFactorEnabled: boolean;
  twoFactorSecret: string | null;
  sessionVersion: number;
}

export interface LoginUserRepositoryPort {
  findByEmail(email: string): Promise<LoginUserAccountRecord | null>;
  /**
   * Atomically bumps the failed-login counter (and conditionally sets
   * lockedUntil once the threshold is reached) in a single DB operation —
   * never a use-case-side read-modify-write, which would silently lose
   * increments under concurrent failed attempts (InitialPrompt.md §10).
   */
  incrementFailedAttempts(
    userId: string,
    now: Date,
  ): Promise<{ failedAttempts: number; lockedUntil: Date | null }>;
  updateLockoutState(
    userId: string,
    state: { failedAttempts: number; lockedUntil: Date | null },
  ): Promise<void>;
}

export interface LoginPasswordHasherPort {
  verify(hash: string, plain: string): Promise<boolean>;
}

export interface LoginRefreshTokenRepositoryPort {
  create(input: {
    userId: string;
    sessionVersion: number;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: string }>;
}

export interface LoginTokenServicePort {
  signAccessToken(userId: string, sessionVersion: number): { token: string; expiresIn: number };
  generateRefreshToken(): { token: string; expiresAt: Date };
}

export interface LoginClockPort {
  now(): Date;
}

// Closed beta (CLAUDE.md "Priorités" §2 Sécurité): an email rejected by the
// allowlist fails exactly like an unknown email — same InvalidCredentialsError,
// same decoy password-hasher call, no findByEmail lookup — so a non-invited
// visitor cannot distinguish it from "no such account" (anti-enumeration,
// InitialPrompt.md §10).
export interface LoginEmailAllowlistPolicyPort {
  isAllowed(email: string): boolean;
}

export interface LoginTotpVerifierPort {
  verify(secret: string, code: string, now: Date): boolean;
}

export interface LoginUseCaseDeps {
  userRepository: LoginUserRepositoryPort;
  passwordHasher: LoginPasswordHasherPort;
  refreshTokenHasher: LoginRefreshTokenHasherPort;
  refreshTokenRepository: LoginRefreshTokenRepositoryPort;
  tokenService: LoginTokenServicePort;
  clock: LoginClockPort;
  idGenerator: LoginIdGeneratorPort;
  lockout: LockoutPolicyConfig;
  policy: LoginEmailAllowlistPolicyPort;
  totpVerifier: LoginTotpVerifierPort;
}

export interface LoginInput {
  email: string;
  password: string;
  totp?: string;
}

export interface LoginResult {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

/**
 * A fixed, non-secret argon2id hash of a dummy password that is never a real
 * credential. Verifying against it on the "unknown email" branch pays the
 * same argon2 cost as the "wrong password" branch, so response latency never
 * betrays whether an email is registered (anti-timing-enumeration,
 * InitialPrompt.md §10). Generated with the same default cost parameters as
 * Argon2PasswordHasher (m=19456, t=2, p=1).
 */
const DECOY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$pNMbhiql4VL5HDBRA2p4Lw$reO3yHDxMqKjRDaE+8cnnsNYJmJMMRvd4CfOexz8A10';

/**
 * Authenticates credentials, enforces brute-force lockout, and issues a
 * fresh access/refresh token pair on success (InitialPrompt.md §6/§10).
 * Unknown email and wrong password both fail with the exact same
 * InvalidCredentialsError (anti-enumeration).
 */
export class LoginUseCase {
  private readonly lockoutPolicy: LockoutPolicy;

  constructor(private readonly deps: LoginUseCaseDeps) {
    this.lockoutPolicy = new LockoutPolicy(deps.lockout);
  }

  async execute(input: LoginInput): Promise<LoginResult> {
    const now = this.deps.clock.now();

    if (!this.deps.policy.isAllowed(input.email)) {
      // Anti-enumeration: short-circuit before ever querying the user
      // repository, but still pay the decoy verify() cost below.
      await this.deps.passwordHasher.verify(DECOY_PASSWORD_HASH, input.password);
      throw new InvalidCredentialsError();
    }

    const user = await this.deps.userRepository.findByEmail(input.email);

    if (user === null) {
      // Anti-timing-enumeration (InitialPrompt.md §10): pay the same argon2
      // verify() cost as a real wrong-password attempt would, so "no such
      // account" is not measurably faster than "wrong password".
      await this.deps.passwordHasher.verify(DECOY_PASSWORD_HASH, input.password);
      throw new InvalidCredentialsError();
    }

    const state: LockoutState = { failedAttempts: user.failedAttempts, lockedUntil: user.lockedUntil };
    if (this.lockoutPolicy.isLocked(state, now)) {
      throw new AccountLockedError();
    }

    const passwordMatches = await this.deps.passwordHasher.verify(user.passwordHash, input.password);
    if (!passwordMatches) {
      await this.deps.userRepository.incrementFailedAttempts(user.id, now);
      throw new InvalidCredentialsError();
    }

    // Second factor: the password was correct, but an account with 2FA enabled
    // is not authenticated until a valid TOTP code is also presented. A missing
    // code is signalled distinctly (TWO_FACTOR_REQUIRED) so the client can
    // prompt for it; a wrong code counts as a failed attempt (brute-force guard
    // on the 6-digit space) and never resets the lockout counter.
    if (user.twoFactorEnabled) {
      if (input.totp === undefined) {
        throw new TwoFactorRequiredError();
      }
      if (user.twoFactorSecret === null || !this.deps.totpVerifier.verify(user.twoFactorSecret, input.totp, now)) {
        await this.deps.userRepository.incrementFailedAttempts(user.id, now);
        throw new InvalidTwoFactorCodeError();
      }
    }

    await this.deps.userRepository.updateLockoutState(
      user.id,
      this.lockoutPolicy.registerSuccessfulAttempt(state, now),
    );

    return this.issueTokens(user.id, user.sessionVersion);
  }

  private async issueTokens(userId: string, sessionVersion: number): Promise<LoginResult> {
    const { token: accessToken, expiresIn } = this.deps.tokenService.signAccessToken(userId, sessionVersion);
    const { token: refreshToken, expiresAt } = this.deps.tokenService.generateRefreshToken();
    const tokenHash = this.deps.refreshTokenHasher.hash(refreshToken);

    await this.deps.refreshTokenRepository.create({
      userId,
      sessionVersion,
      familyId: this.deps.idGenerator.generate(),
      tokenHash,
      expiresAt,
    });

    return { accessToken, expiresIn, refreshToken };
  }
}

import { randomUUID } from 'node:crypto';

import { AccountLockedError, InvalidCredentialsError } from '../../domain/errors.js';
import { LockoutPolicy, type LockoutPolicyConfig, type LockoutState } from '../../domain/lockout-policy.js';

export interface LoginUserAccountRecord {
  id: string;
  email: string;
  passwordHash: string;
  failedAttempts: number;
  lockedUntil: Date | null;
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

export interface LoginRefreshTokenHasherPort {
  hash(token: string): string;
}

export interface LoginRefreshTokenRepositoryPort {
  create(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: string }>;
}

export interface LoginTokenServicePort {
  signAccessToken(userId: string): { token: string; expiresIn: number };
  generateRefreshToken(): { token: string; expiresAt: Date };
}

export interface LoginClockPort {
  now(): Date;
}

export interface LoginUseCaseDeps {
  userRepository: LoginUserRepositoryPort;
  passwordHasher: LoginPasswordHasherPort;
  refreshTokenHasher: LoginRefreshTokenHasherPort;
  refreshTokenRepository: LoginRefreshTokenRepositoryPort;
  tokenService: LoginTokenServicePort;
  clock: LoginClockPort;
  lockout: LockoutPolicyConfig;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface LoginResult {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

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
    const user = await this.deps.userRepository.findByEmail(input.email);

    if (user === null) {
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

    await this.deps.userRepository.updateLockoutState(
      user.id,
      this.lockoutPolicy.registerSuccessfulAttempt(state, now),
    );

    return this.issueTokens(user.id);
  }

  private async issueTokens(userId: string): Promise<LoginResult> {
    const { token: accessToken, expiresIn } = this.deps.tokenService.signAccessToken(userId);
    const { token: refreshToken, expiresAt } = this.deps.tokenService.generateRefreshToken();
    const tokenHash = this.deps.refreshTokenHasher.hash(refreshToken);

    await this.deps.refreshTokenRepository.create({
      userId,
      familyId: randomUUID(),
      tokenHash,
      expiresAt,
    });

    return { accessToken, expiresIn, refreshToken };
  }
}

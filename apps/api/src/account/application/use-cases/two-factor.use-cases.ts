import type { TwoFactorEnrollResponse } from '@arcatv/shared';

import { InvalidCredentialsError, InvalidTwoFactorCodeError, UserNotFoundError } from '../../domain/errors.js';

// ---------------------------------------------------------------------------
// POST /auth/2fa/enroll — generate + store a pending secret, return it for the
// authenticator app. `twoFactorEnabled` stays false until the user confirms.
// ---------------------------------------------------------------------------

export interface EnrollTwoFactorRepositoryPort {
  findEmailById(userId: string): Promise<string | null>;
  setTwoFactorSecret(userId: string, secret: string): Promise<void>;
}

export interface EnrollTwoFactorSecretGeneratorPort {
  generate(): string;
}

export interface EnrollTwoFactorUriBuilderPort {
  build(secret: string, accountLabel: string): string;
}

export class EnrollTwoFactorUseCase {
  constructor(
    private readonly deps: {
      userRepository: EnrollTwoFactorRepositoryPort;
      secretGenerator: EnrollTwoFactorSecretGeneratorPort;
      uriBuilder: EnrollTwoFactorUriBuilderPort;
    },
  ) {}

  async execute(userId: string): Promise<TwoFactorEnrollResponse> {
    const email = await this.deps.userRepository.findEmailById(userId);
    if (email === null) {
      throw new UserNotFoundError();
    }
    const secret = this.deps.secretGenerator.generate();
    await this.deps.userRepository.setTwoFactorSecret(userId, secret);
    return { secret, otpauthUri: this.deps.uriBuilder.build(secret, email) };
  }
}

// ---------------------------------------------------------------------------
// POST /auth/2fa/confirm — prove a first valid code against the pending secret,
// which flips twoFactorEnabled on.
// ---------------------------------------------------------------------------

export interface ConfirmTwoFactorRepositoryPort {
  findTwoFactorById(userId: string): Promise<{ secret: string | null; enabled: boolean } | null>;
  enableTwoFactor(userId: string): Promise<void>;
}

export interface TwoFactorVerifierPort {
  verify(secret: string, code: string, now: Date): boolean;
}

export interface TwoFactorClockPort {
  now(): Date;
}

export class ConfirmTwoFactorUseCase {
  constructor(
    private readonly deps: {
      userRepository: ConfirmTwoFactorRepositoryPort;
      verifier: TwoFactorVerifierPort;
      clock: TwoFactorClockPort;
    },
  ) {}

  async execute(input: { userId: string; code: string }): Promise<void> {
    const record = await this.deps.userRepository.findTwoFactorById(input.userId);
    if (record === null) {
      throw new UserNotFoundError();
    }
    if (record.secret === null || !this.deps.verifier.verify(record.secret, input.code, this.deps.clock.now())) {
      throw new InvalidTwoFactorCodeError();
    }
    await this.deps.userRepository.enableTwoFactor(input.userId);
  }
}

// ---------------------------------------------------------------------------
// POST /auth/2fa/disable — turn 2FA off, re-confirmed by the account password.
// ---------------------------------------------------------------------------

export interface DisableTwoFactorRepositoryPort {
  findCredentialsById(userId: string): Promise<{ id: string; passwordHash: string } | null>;
  disableTwoFactor(userId: string): Promise<void>;
}

export interface DisableTwoFactorPasswordHasherPort {
  verify(hash: string, plain: string): Promise<boolean>;
}

export class DisableTwoFactorUseCase {
  constructor(
    private readonly deps: {
      userRepository: DisableTwoFactorRepositoryPort;
      passwordHasher: DisableTwoFactorPasswordHasherPort;
    },
  ) {}

  async execute(input: { userId: string; password: string }): Promise<void> {
    const record = await this.deps.userRepository.findCredentialsById(input.userId);
    if (record === null) {
      throw new UserNotFoundError();
    }
    if (!(await this.deps.passwordHasher.verify(record.passwordHash, input.password))) {
      throw new InvalidCredentialsError();
    }
    await this.deps.userRepository.disableTwoFactor(input.userId);
  }
}

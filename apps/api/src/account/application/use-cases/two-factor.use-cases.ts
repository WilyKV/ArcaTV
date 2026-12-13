import type { TwoFactorEnrollResponse } from '@arcatv/shared';

import { InvalidCredentialsError, InvalidTwoFactorCodeError, UserNotFoundError } from '../../domain/errors.js';

const ENROLLMENT_LIFETIME_MS = 10 * 60 * 1000;

export interface TwoFactorAccount {
  email: string;
  passwordHash: string;
  sessionVersion: number;
  enabled: boolean;
  secret: string | null;
  pendingSecret: string | null;
  pendingUntil: Date | null;
}

interface TwoFactorCredentials {
  userId: string;
  password: string;
  totp?: string;
}

interface TwoFactorRepository {
  findTwoFactorAccount(userId: string): Promise<TwoFactorAccount | null>;
  stageTwoFactor(userId: string, version: number, secret: string, until: Date): Promise<boolean>;
  confirmTwoFactor(userId: string, version: number, secret: string, now: Date): Promise<boolean>;
  disableTwoFactor(userId: string, version: number): Promise<boolean>;
}

interface TwoFactorDependencies {
  userRepository: TwoFactorRepository;
  passwordHasher: { verify(hash: string, plain: string): Promise<boolean> };
  verifier: { verify(secret: string, code: string, now: Date): boolean };
  secrets: { encrypt(userId: string, secret: string): string; decrypt(userId: string, secret: string): string };
  clock: { now(): Date };
}

async function verifyCredentials(deps: TwoFactorDependencies, input: TwoFactorCredentials): Promise<TwoFactorAccount> {
  const account = await deps.userRepository.findTwoFactorAccount(input.userId);
  if (account === null) {
    throw new UserNotFoundError();
  }
  if (!(await deps.passwordHasher.verify(account.passwordHash, input.password))) {
    throw new InvalidCredentialsError();
  }
  if (account.enabled) {
    const { secret } = account;
    if (secret === null || input.totp === undefined
      || !deps.verifier.verify(deps.secrets.decrypt(input.userId, secret), input.totp, deps.clock.now())) {
      throw new InvalidTwoFactorCodeError();
    }
  }
  return account;
}

export class EnrollTwoFactorUseCase {
  constructor(
    private readonly deps: TwoFactorDependencies & {
      secretGenerator: { generate(): string };
      uriBuilder: { build(secret: string, accountLabel: string): string };
    },
  ) {}

  async execute(input: TwoFactorCredentials): Promise<TwoFactorEnrollResponse> {
    const account = await verifyCredentials(this.deps, input);
    const secret = this.deps.secretGenerator.generate();
    const until = new Date(this.deps.clock.now().getTime() + ENROLLMENT_LIFETIME_MS);
    const staged = await this.deps.userRepository.stageTwoFactor(
      input.userId, account.sessionVersion, this.deps.secrets.encrypt(input.userId, secret), until,
    );
    if (!staged) {
      throw new InvalidCredentialsError();
    }
    return { secret, otpauthUri: this.deps.uriBuilder.build(secret, account.email) };
  }
}

export class ConfirmTwoFactorUseCase {
  constructor(private readonly deps: Omit<TwoFactorDependencies, 'passwordHasher'>) {}

  async execute(input: { userId: string; code: string }): Promise<void> {
    const account = await this.deps.userRepository.findTwoFactorAccount(input.userId);
    if (account === null) {
      throw new UserNotFoundError();
    }
    const now = this.deps.clock.now();
    const { pendingSecret, pendingUntil } = account;
    if (pendingSecret === null || pendingUntil === null || pendingUntil <= now
      || !this.deps.verifier.verify(this.deps.secrets.decrypt(input.userId, pendingSecret), input.code, now)) {
      throw new InvalidTwoFactorCodeError();
    }
    if (!(await this.deps.userRepository.confirmTwoFactor(input.userId, account.sessionVersion, pendingSecret, now))) {
      throw new InvalidTwoFactorCodeError();
    }
  }
}

export class DisableTwoFactorUseCase {
  constructor(private readonly deps: TwoFactorDependencies) {}

  async execute(input: TwoFactorCredentials): Promise<void> {
    const account = await verifyCredentials(this.deps, input);
    if (!account.enabled || !(await this.deps.userRepository.disableTwoFactor(input.userId, account.sessionVersion))) {
      throw new InvalidTwoFactorCodeError();
    }
  }
}

import { InvalidCredentialsError, UserNotFoundError } from '../../domain/errors.js';

export interface DeleteAccountUserRepositoryPort {
  findCredentialsById(userId: string): Promise<{ id: string; passwordHash: string } | null>;
  deleteById(userId: string): Promise<void>;
}

export interface DeleteAccountPasswordHasherPort {
  verify(hash: string, plain: string): Promise<boolean>;
}

export interface DeleteAccountUseCaseDeps {
  userRepository: DeleteAccountUserRepositoryPort;
  passwordHasher: DeleteAccountPasswordHasherPort;
}

/**
 * Permanent, definitive account erasure (Module D / RGPD, tranche D1 —
 * right to erasure) for DELETE /api/v1/auth/me. Gated by a password
 * re-confirmation: a stolen-but-still-valid access token must not, on its
 * own, be sufficient to destroy the account. `userId` always comes from the
 * already-verified access token (ADR-0009), never the request body.
 */
export class DeleteAccountUseCase {
  constructor(private readonly deps: DeleteAccountUseCaseDeps) {}

  async execute(userId: string, password: string): Promise<void> {
    const record = await this.deps.userRepository.findCredentialsById(userId);
    if (record === null) {
      throw new UserNotFoundError();
    }

    const passwordMatches = await this.deps.passwordHasher.verify(record.passwordHash, password);
    if (!passwordMatches) {
      throw new InvalidCredentialsError();
    }

    await this.deps.userRepository.deleteById(userId);
  }
}

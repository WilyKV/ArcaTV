import { InvalidCredentialsError, UserNotFoundError } from '../../domain/errors.js';

export interface ChangePasswordUserRepositoryPort {
  findCredentialsById(userId: string): Promise<{ id: string; passwordHash: string } | null>;
  updatePassword(userId: string, currentHash: string, passwordHash: string): Promise<boolean>;
}

export interface ChangePasswordPasswordHasherPort {
  verify(hash: string, plain: string): Promise<boolean>;
  hash(plain: string): Promise<string>;
}

export interface ChangePasswordUseCaseDeps {
  userRepository: ChangePasswordUserRepositoryPort;
  passwordHasher: ChangePasswordPasswordHasherPort;
}

export interface ChangePasswordInput {
  userId: string;
  currentPassword: string;
  newPassword: string;
}

/**
 * Changes the authenticated user's password for PATCH /api/v1/auth/password.
 * Gated by a re-confirmation of the CURRENT password (a stolen-but-valid access
 * token must not, on its own, be enough to lock the owner out). `userId` always
 * comes from the verified access token (ADR-0009), never the request body. The
 * new password's strength is enforced upstream by the Zod DTO.
 */
export class ChangePasswordUseCase {
  constructor(private readonly deps: ChangePasswordUseCaseDeps) {}

  async execute(input: ChangePasswordInput): Promise<void> {
    const record = await this.deps.userRepository.findCredentialsById(input.userId);
    if (record === null) {
      throw new UserNotFoundError();
    }

    const matches = await this.deps.passwordHasher.verify(record.passwordHash, input.currentPassword);
    if (!matches) {
      throw new InvalidCredentialsError();
    }

    const newHash = await this.deps.passwordHasher.hash(input.newPassword);
    if (!(await this.deps.userRepository.updatePassword(input.userId, record.passwordHash, newHash))) {
      throw new InvalidCredentialsError();
    }
  }
}

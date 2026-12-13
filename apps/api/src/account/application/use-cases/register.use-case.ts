import { EmailAlreadyExistsError, EmailNotAllowedError } from '../../domain/errors.js';
import type { PublicUser } from '../../domain/public-user.js';

export interface RegisterUserRepositoryPort {
  findByEmail(email: string): Promise<{ id: string } | null>;
  create(input: {
    email: string;
    passwordHash: string;
    displayName: string;
  }): Promise<PublicUser>;
}

// ISP (InitialPrompt.md §7): RegisterUseCase only ever calls `hash`, never
// `verify` — the port is scoped to exactly what this use-case needs, rather
// than the full password-hasher surface (Argon2PasswordHasher still
// satisfies this structurally, it just also happens to expose `verify` for
// LoginUseCase's port).
export interface RegisterPasswordHasherPort {
  hash(plain: string): Promise<string>;
}

// Closed beta (CLAUDE.md "Priorités" §2 Sécurité): checked before the
// email-uniqueness lookup so an unregistered address is refused outright
// rather than incidentally revealing whether it's already taken.
export interface RegisterEmailAllowlistPolicyPort {
  isAllowed(email: string): boolean;
}

export interface RegisterUseCaseDeps {
  userRepository: RegisterUserRepositoryPort;
  passwordHasher: RegisterPasswordHasherPort;
  policy: RegisterEmailAllowlistPolicyPort;
  invitation?: { permits(email: string, token: string | undefined): boolean };
}

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
  invitation?: string | undefined;
}

/** Creates a new account: argon2id-hashes the password, enforces email uniqueness. */
export class RegisterUseCase {
  constructor(private readonly deps: RegisterUseCaseDeps) {}

  async execute(input: RegisterInput): Promise<PublicUser> {
    if (!this.deps.policy.isAllowed(input.email)) {
      throw new EmailNotAllowedError();
    }
    if (this.deps.invitation?.permits(input.email, input.invitation) === false) {
      throw new EmailNotAllowedError();
    }

    const existing = await this.deps.userRepository.findByEmail(input.email);
    if (existing !== null) {
      throw new EmailAlreadyExistsError();
    }

    const passwordHash = await this.deps.passwordHasher.hash(input.password);

    return this.deps.userRepository.create({
      email: input.email,
      passwordHash,
      displayName: input.displayName,
    });
  }
}

import { EmailAlreadyExistsError } from '../../domain/errors.js';

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface RegisterUserRepositoryPort {
  findByEmail(email: string): Promise<{ id: string } | null>;
  create(input: {
    email: string;
    passwordHash: string;
    displayName: string;
  }): Promise<PublicUser>;
}

export interface RegisterPasswordHasherPort {
  hash(plain: string): Promise<string>;
  verify(hash: string, plain: string): Promise<boolean>;
}

export interface RegisterUseCaseDeps {
  userRepository: RegisterUserRepositoryPort;
  passwordHasher: RegisterPasswordHasherPort;
}

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
}

/** Creates a new account: argon2id-hashes the password, enforces email uniqueness. */
export class RegisterUseCase {
  constructor(private readonly deps: RegisterUseCaseDeps) {}

  async execute(input: RegisterInput): Promise<PublicUser> {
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

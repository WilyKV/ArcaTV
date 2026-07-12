import { describe, expect, it, jest } from '@jest/globals';

import { EmailAlreadyExistsError, EmailNotAllowedError } from '../../domain/errors.js';
import { EmailAllowlistPolicy } from '../../domain/email-allowlist-policy.js';
import { RegisterUseCase } from './register.use-case.js';

/**
 * Pure use-case unit test: every dependency is a hand-rolled port mock, no
 * Prisma/network/filesystem involved (InitialPrompt.md §7 clean-architecture
 * layering). This file also documents the expected port shapes for the
 * (not-yet-written) production code, since no interface file exists yet to
 * import them from:
 *
 *   interface PublicUser { id: string; email: string; displayName: string; createdAt: string }
 *
 *   interface UserRepositoryPort {
 *     findByEmail(email: string): Promise<{ id: string } | null>;
 *     create(input: { email: string; passwordHash: string; displayName: string }): Promise<PublicUser>;
 *   }
 *
 *   interface PasswordHasherPort {
 *     hash(plain: string): Promise<string>;
 *     verify(hash: string, plain: string): Promise<boolean>;
 *   }
 *
 *   interface EmailAllowlistPolicyPort { isAllowed(email: string): boolean }
 *
 *   class RegisterUseCase {
 *     constructor(deps: {
 *       userRepository: UserRepositoryPort;
 *       passwordHasher: PasswordHasherPort;
 *       policy: EmailAllowlistPolicyPort;
 *     });
 *     execute(input: { email: string; password: string; displayName: string }): Promise<PublicUser>;
 *   }
 *
 * RED phase addition (bêta fermée allowlist, CLAUDE.md "Priorités" §2
 * Sécurité): `RegisterUseCaseDeps` does not have a `policy` field yet and
 * `../../domain/email-allowlist-policy.js` does not exist yet, so every test
 * below — and, transitively, every test in this file, since they share one
 * module — currently fails (import/compile error). That failure is the
 * expected Red signal: the Green phase must add the `policy` dependency to
 * `RegisterUseCase` and check it *before* the email-uniqueness check, since
 * a closed beta should refuse an unregistered address outright rather than
 * report whether it's already taken.
 */

interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

function createUserRepositoryMock() {
  return {
    findByEmail: jest.fn(
      (_email: string): Promise<{ id: string } | null> => Promise.resolve(null),
    ),
    create: jest.fn(
      (input: {
        email: string;
        passwordHash: string;
        displayName: string;
      }): Promise<PublicUser> =>
        Promise.resolve({
          id: 'user-1',
          email: input.email,
          displayName: input.displayName,
          createdAt: '2026-07-05T12:00:00.000Z',
        }),
    ),
  };
}

function createPasswordHasherMock() {
  return {
    hash: jest.fn((plain: string): Promise<string> => Promise.resolve(`hashed(${plain})`)),
    verify: jest.fn(
      (_hash: string, _plain: string): Promise<boolean> => Promise.resolve(true),
    ),
  };
}

/**
 * Defaults to "allow everyone" (equivalent to an empty allowlist / no
 * AUTH_ALLOWED_EMAILS configured — today's behavior), so every pre-existing
 * test below keeps working unchanged once `policy` becomes a required
 * dependency. Individual allowlist-specific tests override `isAllowed` via
 * `.mockReturnValue(false)`.
 */
function createPolicyMock() {
  return {
    isAllowed: jest.fn((_email: string): boolean => true),
  };
}

describe('RegisterUseCase', () => {
  it('hashes the password and persists the account when the email is not already taken', async () => {
    const userRepository = createUserRepositoryMock();
    const passwordHasher = createPasswordHasherMock();
    const useCase = new RegisterUseCase({ userRepository, passwordHasher, policy: createPolicyMock() });

    const result = await useCase.execute({
      email: 'new-user@bingelog.test',
      password: 'Correct-Horse-9!',
      displayName: 'Jane Doe',
    });

    expect(passwordHasher.hash).toHaveBeenCalledWith('Correct-Horse-9!');
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'new-user@bingelog.test',
        passwordHash: 'hashed(Correct-Horse-9!)',
        displayName: 'Jane Doe',
      }),
    );
    expect(result).toEqual({
      id: 'user-1',
      email: 'new-user@bingelog.test',
      displayName: 'Jane Doe',
      createdAt: '2026-07-05T12:00:00.000Z',
    });
  });

  it('never includes the plaintext password anywhere on the returned user', async () => {
    const useCase = new RegisterUseCase({
      userRepository: createUserRepositoryMock(),
      passwordHasher: createPasswordHasherMock(),
      policy: createPolicyMock(),
    });

    const result = await useCase.execute({
      email: 'new-user@bingelog.test',
      password: 'Correct-Horse-9!',
      displayName: 'Jane Doe',
    });

    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(result)).not.toContain('Correct-Horse-9!');
  });

  it('rejects registration with EmailAlreadyExistsError when the email is already taken', async () => {
    const userRepository = createUserRepositoryMock();
    userRepository.findByEmail.mockResolvedValue({ id: 'existing-user' });
    const passwordHasher = createPasswordHasherMock();
    const useCase = new RegisterUseCase({ userRepository, passwordHasher, policy: createPolicyMock() });

    await expect(
      useCase.execute({
        email: 'taken@bingelog.test',
        password: 'Correct-Horse-9!',
        displayName: 'Jane Doe',
      }),
    ).rejects.toBeInstanceOf(EmailAlreadyExistsError);
  });

  it('does not hash the password or attempt to create a user when the email is already taken', async () => {
    const userRepository = createUserRepositoryMock();
    userRepository.findByEmail.mockResolvedValue({ id: 'existing-user' });
    const passwordHasher = createPasswordHasherMock();
    const useCase = new RegisterUseCase({ userRepository, passwordHasher, policy: createPolicyMock() });

    await expect(
      useCase.execute({
        email: 'taken@bingelog.test',
        password: 'Correct-Horse-9!',
        displayName: 'Jane Doe',
      }),
    ).rejects.toThrow();

    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(userRepository.create).not.toHaveBeenCalled();
  });

  describe('email allowlist (bêta fermée, CLAUDE.md "Priorités" §2 Sécurité)', () => {
    it('rejects registration with EmailNotAllowedError when the email is not in the allowlist', async () => {
      const userRepository = createUserRepositoryMock();
      const passwordHasher = createPasswordHasherMock();
      const policy = createPolicyMock();
      policy.isAllowed.mockReturnValue(false);
      const useCase = new RegisterUseCase({ userRepository, passwordHasher, policy });

      await expect(
        useCase.execute({
          email: 'not-invited@bingelog.test',
          password: 'Correct-Horse-9!',
          displayName: 'Jane Doe',
        }),
      ).rejects.toBeInstanceOf(EmailNotAllowedError);
    });

    it('never checks email uniqueness, hashes the password, or creates the user when the email is not in the allowlist', async () => {
      const userRepository = createUserRepositoryMock();
      const passwordHasher = createPasswordHasherMock();
      const policy = createPolicyMock();
      policy.isAllowed.mockReturnValue(false);
      const useCase = new RegisterUseCase({ userRepository, passwordHasher, policy });

      await expect(
        useCase.execute({
          email: 'not-invited@bingelog.test',
          password: 'Correct-Horse-9!',
          displayName: 'Jane Doe',
        }),
      ).rejects.toThrow();

      expect(userRepository.findByEmail).not.toHaveBeenCalled();
      expect(passwordHasher.hash).not.toHaveBeenCalled();
      expect(userRepository.create).not.toHaveBeenCalled();
    });

    it('checks the allowlist against the exact email supplied by the caller', async () => {
      const userRepository = createUserRepositoryMock();
      const passwordHasher = createPasswordHasherMock();
      const policy = createPolicyMock();
      policy.isAllowed.mockReturnValue(false);
      const useCase = new RegisterUseCase({ userRepository, passwordHasher, policy });

      await useCase
        .execute({
          email: 'not-invited@bingelog.test',
          password: 'Correct-Horse-9!',
          displayName: 'Jane Doe',
        })
        .catch(() => undefined);

      expect(policy.isAllowed).toHaveBeenCalledWith('not-invited@bingelog.test');
    });

    it('proceeds with the normal registration flow when the email is present in a restrictive allowlist', async () => {
      const userRepository = createUserRepositoryMock();
      const passwordHasher = createPasswordHasherMock();
      const policy = createPolicyMock();
      policy.isAllowed.mockImplementation((email: string) => email === 'invited@bingelog.test');
      const useCase = new RegisterUseCase({ userRepository, passwordHasher, policy });

      const result = await useCase.execute({
        email: 'invited@bingelog.test',
        password: 'Correct-Horse-9!',
        displayName: 'Jane Doe',
      });

      expect(passwordHasher.hash).toHaveBeenCalledWith('Correct-Horse-9!');
      expect(userRepository.create).toHaveBeenCalled();
      expect(result.email).toBe('invited@bingelog.test');
    });

    it('proceeds with the normal registration flow when the allowlist is empty (no restriction), using the real EmailAllowlistPolicy', async () => {
      const userRepository = createUserRepositoryMock();
      const passwordHasher = createPasswordHasherMock();
      const policy = new EmailAllowlistPolicy([]);
      const useCase = new RegisterUseCase({ userRepository, passwordHasher, policy });

      const result = await useCase.execute({
        email: 'anyone@bingelog.test',
        password: 'Correct-Horse-9!',
        displayName: 'Jane Doe',
      });

      expect(userRepository.create).toHaveBeenCalled();
      expect(result.email).toBe('anyone@bingelog.test');
    });
  });
});

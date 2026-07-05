import { describe, expect, it, jest } from '@jest/globals';

import { EmailAlreadyExistsError } from '../../domain/errors.js';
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
 *   class RegisterUseCase {
 *     constructor(deps: { userRepository: UserRepositoryPort; passwordHasher: PasswordHasherPort });
 *     execute(input: { email: string; password: string; displayName: string }): Promise<PublicUser>;
 *   }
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

describe('RegisterUseCase', () => {
  it('hashes the password and persists the account when the email is not already taken', async () => {
    const userRepository = createUserRepositoryMock();
    const passwordHasher = createPasswordHasherMock();
    const useCase = new RegisterUseCase({ userRepository, passwordHasher });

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
    const useCase = new RegisterUseCase({ userRepository, passwordHasher });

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
    const useCase = new RegisterUseCase({ userRepository, passwordHasher });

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
});

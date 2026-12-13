import { describe, expect, it, jest } from '@jest/globals';

import { InvalidCredentialsError, UserNotFoundError } from '../../domain/errors.js';
import {
  ChangePasswordUseCase,
  type ChangePasswordPasswordHasherPort,
  type ChangePasswordUserRepositoryPort,
} from './change-password.use-case.js';

function createDeps(options: { record?: { id: string; passwordHash: string } | null; currentMatches?: boolean } = {}) {
  const record = options.record === undefined ? { id: 'user-1', passwordHash: 'old-hash' } : options.record;
  const userRepository = {
    findCredentialsById: jest.fn<ChangePasswordUserRepositoryPort['findCredentialsById']>(() => Promise.resolve(record)),
    updatePassword: jest.fn<ChangePasswordUserRepositoryPort['updatePassword']>(() => Promise.resolve(true)),
  };
  const passwordHasher = {
    verify: jest.fn<ChangePasswordPasswordHasherPort['verify']>(() => Promise.resolve(options.currentMatches ?? true)),
    hash: jest.fn<ChangePasswordPasswordHasherPort['hash']>(() => Promise.resolve('new-hash')),
  };
  return { userRepository, passwordHasher };
}

describe('ChangePasswordUseCase', () => {
  const input = { userId: 'user-1', currentPassword: 'Old-Pass9!', newPassword: 'New-Pass9!' };

  it('verifies the current password, hashes the new one and persists it', async () => {
    const deps = createDeps();
    await new ChangePasswordUseCase(deps).execute(input);

    expect(deps.passwordHasher.verify).toHaveBeenCalledWith('old-hash', 'Old-Pass9!');
    expect(deps.passwordHasher.hash).toHaveBeenCalledWith('New-Pass9!');
    expect(deps.userRepository.updatePassword).toHaveBeenCalledWith('user-1', 'old-hash', 'new-hash');
  });

  it('rejects with InvalidCredentialsError when the current password is wrong (never persists)', async () => {
    const deps = createDeps({ currentMatches: false });
    await expect(new ChangePasswordUseCase(deps).execute(input)).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(deps.userRepository.updatePassword).not.toHaveBeenCalled();
  });

  it('rejects with UserNotFoundError when the account no longer exists', async () => {
    const deps = createDeps({ record: null });
    await expect(new ChangePasswordUseCase(deps).execute(input)).rejects.toBeInstanceOf(UserNotFoundError);
    expect(deps.passwordHasher.verify).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, jest } from '@jest/globals';

import { InvalidCredentialsError, UserNotFoundError } from '../../domain/errors.js';
import {
  DeleteAccountUseCase,
  type DeleteAccountPasswordHasherPort,
  type DeleteAccountUserRepositoryPort,
} from './delete-account.use-case.js';

/**
 * Pure use-case unit test with mocked ports (Module D / RGPD, tranche D1):
 * DELETE /api/v1/auth/me — permanent, definitive account erasure gated by a
 * password re-confirmation (a stolen-but-still-valid access token must not,
 * on its own, be sufficient to destroy the account). Documents the expected
 * contract for the (not-yet-written) production code:
 *
 *   interface DeleteAccountUserRepositoryPort {
 *     findCredentialsById(userId: string): Promise<{ id: string; passwordHash: string } | null>;
 *     deleteById(userId: string): Promise<void>;
 *   }
 *   interface DeleteAccountPasswordHasherPort {
 *     verify(hash: string, plain: string): Promise<boolean>;
 *   }
 *   interface DeleteAccountUseCaseDeps {
 *     userRepository: DeleteAccountUserRepositoryPort;
 *     passwordHasher: DeleteAccountPasswordHasherPort;
 *   }
 *   class DeleteAccountUseCase {
 *     constructor(deps: DeleteAccountUseCaseDeps);
 *     execute(userId: string, password: string): Promise<void>;
 *   }
 *
 * Every relation carrying a foreign key to `User` is declared
 * `onDelete: Cascade` in schema.prisma (RefreshToken, TrackedItem,
 * EpisodeWatch, Rating, List, Favorite, ImportJob — ListItem/ImportRecord
 * cascade transitively through List/ImportJob), so a repository-level
 * `deleteById` backed by a single `prisma.user.delete({ where: { id } })`
 * purges every one of the user's rows at the DB level. This unit test only
 * proves the USE-CASE's own decision logic (look up credentials, verify the
 * password, delete iff it matches, exactly once, never before verification
 * succeeds); the actual cross-table cascade is exercised end-to-end by
 * apps/api/test/account-deletion.e2e-spec.ts.
 */

interface CredentialsRecord {
  id: string;
  passwordHash: string;
}

function buildCredentials(overrides: Partial<CredentialsRecord> = {}): CredentialsRecord {
  return {
    id: 'user-1',
    passwordHash: 'hashed-password',
    ...overrides,
  };
}

function createDeps(record: CredentialsRecord | null) {
  const userRepository = {
    findCredentialsById: jest.fn<DeleteAccountUserRepositoryPort['findCredentialsById']>(
      (_userId: string) => Promise.resolve(record),
    ),
    deleteById: jest.fn<DeleteAccountUserRepositoryPort['deleteById']>((_userId: string) =>
      Promise.resolve(undefined),
    ),
  };
  const passwordHasher = {
    verify: jest.fn<DeleteAccountPasswordHasherPort['verify']>((_hash: string, _plain: string) =>
      Promise.resolve(true),
    ),
  };

  return { userRepository, passwordHasher };
}

function createUseCase(deps: ReturnType<typeof createDeps>): DeleteAccountUseCase {
  return new DeleteAccountUseCase(deps);
}

describe('DeleteAccountUseCase', () => {
  it('deletes the account exactly once when the supplied password matches the stored hash', async () => {
    const deps = createDeps(buildCredentials());
    const useCase = createUseCase(deps);

    await useCase.execute('user-1', 'correct-password');

    expect(deps.userRepository.deleteById).toHaveBeenCalledTimes(1);
    expect(deps.userRepository.deleteById).toHaveBeenCalledWith('user-1');
  });

  it('calls the password hasher with (storedHash, suppliedPlaintext), in that order', async () => {
    const deps = createDeps(buildCredentials({ passwordHash: 'stored-hash-xyz' }));
    const useCase = createUseCase(deps);

    await useCase.execute('user-1', 'correct-password');

    expect(deps.passwordHasher.verify).toHaveBeenCalledWith('stored-hash-xyz', 'correct-password');
  });

  it('looks up credentials using the exact userId passed to execute(), unchanged', async () => {
    const deps = createDeps(buildCredentials({ id: 'user-42' }));
    const useCase = createUseCase(deps);

    await useCase.execute('user-42', 'correct-password');

    expect(deps.userRepository.findCredentialsById).toHaveBeenCalledTimes(1);
    expect(deps.userRepository.findCredentialsById).toHaveBeenCalledWith('user-42');
  });

  it('rejects with InvalidCredentialsError when the password does not match, and NEVER deletes the account', async () => {
    const deps = createDeps(buildCredentials());
    deps.passwordHasher.verify.mockResolvedValue(false);
    const useCase = createUseCase(deps);

    await expect(useCase.execute('user-1', 'wrong-password')).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    expect(deps.userRepository.deleteById).not.toHaveBeenCalled();
  });

  it('rejects with UserNotFoundError when no credentials record exists for the given userId (already-deleted account, still-valid token), and never calls verify or deleteById', async () => {
    const deps = createDeps(null);
    const useCase = createUseCase(deps);

    await expect(useCase.execute('ghost-user-id', 'whatever')).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
    expect(deps.passwordHasher.verify).not.toHaveBeenCalled();
    expect(deps.userRepository.deleteById).not.toHaveBeenCalled();
  });

  it('never calls deleteById before passwordHasher.verify() has resolved (verify-then-delete ordering, not the reverse)', async () => {
    const deps = createDeps(buildCredentials());
    const callOrder: string[] = [];
    deps.passwordHasher.verify.mockImplementation((_hash: string, _plain: string) => {
      callOrder.push('verify');
      return Promise.resolve(true);
    });
    deps.userRepository.deleteById.mockImplementation((_userId: string) => {
      callOrder.push('deleteById');
      return Promise.resolve(undefined);
    });
    const useCase = createUseCase(deps);

    await useCase.execute('user-1', 'correct-password');

    expect(callOrder).toEqual(['verify', 'deleteById']);
  });

  it('never calls findCredentialsById more than once per execute()', async () => {
    const deps = createDeps(buildCredentials());
    const useCase = createUseCase(deps);

    await useCase.execute('user-1', 'correct-password');

    expect(deps.userRepository.findCredentialsById).toHaveBeenCalledTimes(1);
  });

  it('resolves to undefined (no return value) on success', async () => {
    const deps = createDeps(buildCredentials());
    const useCase = createUseCase(deps);

    await expect(useCase.execute('user-1', 'correct-password')).resolves.toBeUndefined();
  });
});

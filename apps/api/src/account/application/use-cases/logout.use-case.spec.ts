import { describe, expect, it, jest } from '@jest/globals';

import { LogoutUseCase } from './logout.use-case.js';

/**
 * Pure use-case unit test with mocked ports. Documents the expected contract
 * for the (not-yet-written) production code:
 *
 *   interface RefreshTokenRepositoryPort {
 *     findByTokenHash(hash: string): Promise<{ id: string; revokedAt: Date | null } | null>;
 *     revoke(id: string, patch?: { replacedByTokenId?: string }): Promise<void>;
 *   }
 *   interface RefreshTokenHasherPort { hash(token: string): string }
 *
 *   class LogoutUseCase {
 *     constructor(deps: {
 *       refreshTokenRepository: RefreshTokenRepositoryPort;
 *       refreshTokenHasher: RefreshTokenHasherPort;
 *     });
 *     execute(input: { refreshToken: string }): Promise<void>;
 *   }
 */

function createDeps(stored: { id: string; revokedAt: Date | null } | null) {
  const refreshTokenRepository = {
    findByTokenHash: jest.fn(
      (_hash: string): Promise<{ id: string; revokedAt: Date | null } | null> =>
        Promise.resolve(stored),
    ),
    revoke: jest.fn(
      (_id: string, _patch?: { replacedByTokenId?: string }) => Promise.resolve(undefined),
    ),
  };
  const refreshTokenHasher = { hash: jest.fn((token: string): string => `hash(${token})`) };

  return { refreshTokenRepository, refreshTokenHasher };
}

describe('LogoutUseCase', () => {
  it('revokes the current refresh token', async () => {
    const deps = createDeps({ id: 'refresh-1', revokedAt: null });
    const useCase = new LogoutUseCase(deps);

    await useCase.execute({ refreshToken: 'presented-token' });

    expect(deps.refreshTokenHasher.hash).toHaveBeenCalledWith('presented-token');
    expect(deps.refreshTokenRepository.findByTokenHash).toHaveBeenCalledWith(
      'hash(presented-token)',
    );
    expect(deps.refreshTokenRepository.revoke).toHaveBeenCalledWith(
      'refresh-1',
      expect.anything(),
    );
  });

  it('is idempotent: logging out with a token that matches no stored record does not throw', async () => {
    const deps = createDeps(null);
    const useCase = new LogoutUseCase(deps);

    await expect(useCase.execute({ refreshToken: 'unknown-token' })).resolves.toBeUndefined();
    expect(deps.refreshTokenRepository.revoke).not.toHaveBeenCalled();
  });

  it('does not re-revoke (or throw for) a token that was already revoked', async () => {
    const deps = createDeps({ id: 'refresh-1', revokedAt: new Date('2026-07-05T00:00:00.000Z') });
    const useCase = new LogoutUseCase(deps);

    await expect(useCase.execute({ refreshToken: 'presented-token' })).resolves.toBeUndefined();
    expect(deps.refreshTokenRepository.revoke).not.toHaveBeenCalled();
  });
});

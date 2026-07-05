import { describe, expect, it, jest } from '@jest/globals';

import { RefreshTokenInvalidError, RefreshTokenReusedError } from '../../domain/errors.js';
import { RefreshUseCase } from './refresh.use-case.js';

/**
 * Pure use-case unit test with mocked ports for refresh-token rotation and
 * replay detection (InitialPrompt.md §10). Documents the expected contract
 * for the (not-yet-written) production code:
 *
 *   interface RefreshTokenRecord {
 *     id: string; userId: string; familyId: string; tokenHash: string;
 *     expiresAt: Date; revokedAt: Date | null; replacedByTokenId: string | null;
 *   }
 *   interface RefreshTokenRepositoryPort {
 *     findByTokenHash(hash: string): Promise<RefreshTokenRecord | null>;
 *     create(input: { userId: string; familyId: string; tokenHash: string; expiresAt: Date }): Promise<{ id: string }>;
 *     revoke(id: string, patch: { replacedByTokenId?: string }): Promise<void>;
 *     revokeFamily(familyId: string): Promise<void>;
 *   }
 *   interface RefreshTokenHasherPort { hash(token: string): string }
 *   interface TokenServicePort {
 *     signAccessToken(userId: string): { token: string; expiresIn: number };
 *     generateRefreshToken(): { token: string; expiresAt: Date };
 *   }
 *   interface ClockPort { now(): Date }
 *
 *   class RefreshUseCase {
 *     constructor(deps: {
 *       refreshTokenRepository: RefreshTokenRepositoryPort;
 *       refreshTokenHasher: RefreshTokenHasherPort;
 *       tokenService: TokenServicePort;
 *       clock: ClockPort;
 *     });
 *     execute(input: { refreshToken: string }): Promise<{
 *       accessToken: string; expiresIn: number; refreshToken: string;
 *     }>;
 *   }
 */

const NOW = new Date('2026-07-05T12:00:00.000Z');

interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
}

function buildRecord(overrides: Partial<RefreshTokenRecord> = {}): RefreshTokenRecord {
  return {
    id: 'refresh-1',
    userId: 'user-1',
    familyId: 'family-1',
    tokenHash: 'hash(presented-token)',
    expiresAt: new Date(NOW.getTime() + 60_000),
    revokedAt: null,
    replacedByTokenId: null,
    ...overrides,
  };
}

function createDeps(stored: RefreshTokenRecord | null) {
  const refreshTokenRepository = {
    findByTokenHash: jest.fn(
      async (_hash: string): Promise<RefreshTokenRecord | null> => stored,
    ),
    create: jest.fn(
      async (_input: {
        userId: string;
        familyId: string;
        tokenHash: string;
        expiresAt: Date;
      }): Promise<{ id: string }> => ({ id: 'refresh-2' }),
    ),
    revoke: jest.fn(async (_id: string, _patch: { replacedByTokenId?: string }) => undefined),
    revokeFamily: jest.fn(async (_familyId: string) => undefined),
  };
  const refreshTokenHasher = { hash: jest.fn((token: string): string => `hash(${token})`) };
  const tokenService = {
    signAccessToken: jest.fn((_userId: string) => ({
      token: 'new-access-token',
      expiresIn: 900,
    })),
    generateRefreshToken: jest.fn(() => ({
      token: 'new-raw-refresh-token',
      expiresAt: new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000),
    })),
  };
  const clock = { now: jest.fn((): Date => NOW) };

  return { refreshTokenRepository, refreshTokenHasher, tokenService, clock };
}

describe('RefreshUseCase', () => {
  it('rotates a valid, unexpired, unrevoked refresh token into a new access/refresh pair', async () => {
    const deps = createDeps(buildRecord());
    const useCase = new RefreshUseCase(deps);

    const result = await useCase.execute({ refreshToken: 'presented-token' });

    expect(result.accessToken).toBe('new-access-token');
    expect(result.refreshToken).toBe('new-raw-refresh-token');
  });

  it('preserves the familyId across rotation', async () => {
    const deps = createDeps(buildRecord({ familyId: 'family-42' }));
    const useCase = new RefreshUseCase(deps);

    await useCase.execute({ refreshToken: 'presented-token' });

    expect(deps.refreshTokenRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ familyId: 'family-42' }),
    );
  });

  it('revokes the consumed token and links it to its replacement', async () => {
    const deps = createDeps(buildRecord({ id: 'old-refresh-id' }));
    const useCase = new RefreshUseCase(deps);

    await useCase.execute({ refreshToken: 'presented-token' });

    expect(deps.refreshTokenRepository.revoke).toHaveBeenCalledWith(
      'old-refresh-id',
      expect.objectContaining({ replacedByTokenId: 'refresh-2' }),
    );
  });

  it('stores only the HASH of the newly issued refresh token', async () => {
    const deps = createDeps(buildRecord());
    const useCase = new RefreshUseCase(deps);

    await useCase.execute({ refreshToken: 'presented-token' });

    expect(deps.refreshTokenRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ tokenHash: 'hash(new-raw-refresh-token)' }),
    );
  });

  it('rejects with RefreshTokenInvalidError when the presented token matches no stored record', async () => {
    const deps = createDeps(null);
    const useCase = new RefreshUseCase(deps);

    await expect(useCase.execute({ refreshToken: 'unknown-token' })).rejects.toBeInstanceOf(
      RefreshTokenInvalidError,
    );
    expect(deps.refreshTokenRepository.create).not.toHaveBeenCalled();
  });

  it('rejects with RefreshTokenInvalidError when the stored token is past its expiresAt', async () => {
    const deps = createDeps(buildRecord({ expiresAt: new Date(NOW.getTime() - 1) }));
    const useCase = new RefreshUseCase(deps);

    await expect(useCase.execute({ refreshToken: 'presented-token' })).rejects.toBeInstanceOf(
      RefreshTokenInvalidError,
    );
  });

  it('detects reuse of an already-rotated token and revokes the whole family instead of rotating', async () => {
    const deps = createDeps(
      buildRecord({
        familyId: 'family-compromised',
        revokedAt: new Date(NOW.getTime() - 1000),
        replacedByTokenId: 'some-later-token',
      }),
    );
    const useCase = new RefreshUseCase(deps);

    await expect(useCase.execute({ refreshToken: 'presented-token' })).rejects.toBeInstanceOf(
      RefreshTokenReusedError,
    );

    expect(deps.refreshTokenRepository.revokeFamily).toHaveBeenCalledWith('family-compromised');
    expect(deps.refreshTokenRepository.create).not.toHaveBeenCalled();
  });

  it('exposes the compromised familyId on the thrown RefreshTokenReusedError', async () => {
    const deps = createDeps(
      buildRecord({ familyId: 'family-compromised', revokedAt: new Date(NOW.getTime() - 1000) }),
    );
    const useCase = new RefreshUseCase(deps);

    expect.assertions(2);
    try {
      await useCase.execute({ refreshToken: 'presented-token' });
    } catch (caught: unknown) {
      // Narrow via `instanceof` (asserted first) before reading `familyId`,
      // rather than casting a `RefreshResult | RefreshTokenReusedError`
      // union — `RefreshResult` has no `familyId`, which is exactly what
      // tripped up the previous `.catch((caught) => caught as ...)` typing.
      expect(caught).toBeInstanceOf(RefreshTokenReusedError);
      expect((caught as RefreshTokenReusedError).familyId).toBe('family-compromised');
    }
  });
});

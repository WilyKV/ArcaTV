import { AuthErrorCode } from '@arcatv/shared';
import { describe, expect, it, jest } from '@jest/globals';

import { UserNotFoundError } from '../../domain/errors.js';
import type { PublicUser } from '../../domain/public-user.js';
import { GetMeUseCase, type GetMeUserRepositoryPort } from './get-me.use-case.js';

/**
 * Pure use-case unit test: the repository port is a hand-rolled mock, no
 * Prisma/network/filesystem involved (InitialPrompt.md §7 clean-architecture
 * layering). Documents the expected contract for the (not-yet-written)
 * production code:
 *
 *   interface GetMeUserRepositoryPort {
 *     findById(userId: string): Promise<PublicUser | null>;
 *   }
 *
 *   interface GetMeUseCaseDeps {
 *     userRepository: GetMeUserRepositoryPort;
 *   }
 *
 *   class GetMeUseCase {
 *     constructor(deps: GetMeUseCaseDeps);
 *     execute(userId: string): Promise<PublicUser>;
 *   }
 *
 * Why `findById` can return `null` even though the caller (`@CurrentUser()`,
 * fed by the global `JwtAuthGuard`) only ever hands over a `userId` from a
 * cryptographically-valid access token: the guard "validates the JWT only,
 * not the user's existence in the DB" (apps/api/test/auth-guard.e2e-spec.ts).
 * A user can be soft-deleted (`User.deletedAt`, see
 * apps/api/src/account/infrastructure/prisma-user.repository.ts) after a
 * still-unexpired access token was issued, so `GetMeUseCase` must handle the
 * "authenticated but gone" case itself instead of assuming `findById` always
 * hits — that's exactly what `UserNotFoundError` (apps/api/src/account/
 * domain/errors.ts) is for.
 */

function buildUser(
  overrides: Partial<PublicUser & { isAdmin: boolean; twoFactorEnabled: boolean }> = {},
): PublicUser & { isAdmin: boolean; twoFactorEnabled: boolean } {
  return {
    id: 'user-1',
    email: 'jane@arcatv.test',
    displayName: 'Jane Doe',
    createdAt: '2026-07-05T12:00:00.000Z',
    isAdmin: false,
    twoFactorEnabled: false,
    ...overrides,
  };
}

function createDeps(
  user: (PublicUser & { isAdmin: boolean; twoFactorEnabled: boolean }) | null,
  cloudEnabled = false,
) {
  const userRepository = {
    findById: jest.fn<GetMeUserRepositoryPort['findById']>((_userId: string) =>
      Promise.resolve(user),
    ),
  };
  const cloudAccessPolicy = {
    isCloudEnabled: jest.fn<(email: string, isAdmin?: boolean) => boolean>(() => cloudEnabled),
  };

  return { userRepository, cloudAccessPolicy };
}

function createUseCase(deps: ReturnType<typeof createDeps>): GetMeUseCase {
  return new GetMeUseCase(deps);
}

describe('GetMeUseCase', () => {
  it('returns the PublicUser (with cloudEnabled) the repository resolves for the given userId', async () => {
    const deps = createDeps(buildUser());
    const useCase = createUseCase(deps);

    const result = await useCase.execute('user-1');

    expect(result).toEqual({ ...buildUser(), cloudEnabled: false });
    expect(result.isAdmin).toBe(false);
  });

  it('marks cloudEnabled true when the cloud-access policy grants it for the account email', async () => {
    const deps = createDeps(buildUser(), true);
    const useCase = createUseCase(deps);

    const result = await useCase.execute('user-1');

    expect(deps.cloudAccessPolicy.isCloudEnabled).toHaveBeenCalledWith('jane@arcatv.test', false);
    expect(result.cloudEnabled).toBe(true);
  });

  it('exposes isAdmin and threads it into the cloud-access policy', async () => {
    const deps = createDeps(buildUser({ isAdmin: true }), true);
    const useCase = createUseCase(deps);

    const result = await useCase.execute('user-1');

    expect(result.isAdmin).toBe(true);
    expect(deps.cloudAccessPolicy.isCloudEnabled).toHaveBeenCalledWith('jane@arcatv.test', true);
  });

  it('passes the exact userId through to the repository, unchanged', async () => {
    const deps = createDeps(buildUser({ id: 'user-42' }));
    const useCase = createUseCase(deps);

    await useCase.execute('user-42');

    expect(deps.userRepository.findById).toHaveBeenCalledTimes(1);
    expect(deps.userRepository.findById).toHaveBeenCalledWith('user-42');
  });

  it('never adds or leaks sensitive fields (e.g. passwordHash) on the returned user', async () => {
    const deps = createDeps(buildUser());
    const useCase = createUseCase(deps);

    const result = await useCase.execute('user-1');

    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('failedAttempts');
    expect(result).not.toHaveProperty('lockedUntil');
  });

  it('rejects with UserNotFoundError when the repository finds no user for the given userId', async () => {
    const deps = createDeps(null);
    const useCase = createUseCase(deps);

    await expect(useCase.execute('unknown-user-id')).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it('rejects with UserNotFoundError for a valid-token-but-soft-deleted-account userId (repository returns null post deletedAt filtering)', async () => {
    // Mirrors PrismaUserRepository.findByEmail's existing soft-delete
    // filtering (`user.deletedAt !== null` => null); findById is expected to
    // apply the same rule. From this use-case's perspective it is simply
    // "the repository found nothing", but this test documents the specific
    // real-world trigger this error exists for: a still-unexpired access
    // token surviving the account's soft deletion.
    const deps = createDeps(null);
    const useCase = createUseCase(deps);

    await expect(
      useCase.execute('soft-deleted-user-id'),
    ).rejects.toBeInstanceOf(UserNotFoundError);
  });

  it('never calls the repository more than once per execute()', async () => {
    const deps = createDeps(buildUser());
    const useCase = createUseCase(deps);

    await useCase.execute('user-1');

    expect(deps.userRepository.findById).toHaveBeenCalledTimes(1);
  });

  it('carries the stable, machine-readable USER_NOT_FOUND code on the thrown error (InitialPrompt.md §9/§10 problem+json contract)', async () => {
    const deps = createDeps(null);
    const useCase = createUseCase(deps);

    expect.assertions(2);
    try {
      await useCase.execute('unknown-user-id');
    } catch (caught: unknown) {
      expect(caught).toBeInstanceOf(UserNotFoundError);
      expect((caught as UserNotFoundError).code).toBe(AuthErrorCode.USER_NOT_FOUND);
    }
  });
});

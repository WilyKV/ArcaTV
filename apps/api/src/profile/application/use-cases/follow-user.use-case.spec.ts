import { describe, expect, it, jest } from '@jest/globals';

import { FollowUserUseCase } from './follow-user.use-case.js';
import { CannotFollowSelfError, ProfileUserNotFoundError } from '../../domain/errors.js';

const FOLLOWER = 'user-1';
const TARGET = 'user-2';

function createDeps() {
  return {
    followWriter: { follow: jest.fn<(a: string, b: string) => Promise<void>>() },
    targetReader: { userExists: jest.fn<(userId: string) => Promise<boolean>>() },
  };
}

describe('FollowUserUseCase', () => {
  it('follows an existing target user', async () => {
    const deps = createDeps();
    deps.targetReader.userExists.mockResolvedValue(true);
    deps.followWriter.follow.mockResolvedValue(undefined);

    await new FollowUserUseCase(deps).execute({ followerId: FOLLOWER, targetUserId: TARGET });

    expect(deps.followWriter.follow).toHaveBeenCalledWith(FOLLOWER, TARGET);
  });

  it('rejects following oneself and never touches the writer', async () => {
    const deps = createDeps();

    await expect(
      new FollowUserUseCase(deps).execute({ followerId: FOLLOWER, targetUserId: FOLLOWER }),
    ).rejects.toBeInstanceOf(CannotFollowSelfError);
    expect(deps.followWriter.follow).not.toHaveBeenCalled();
    expect(deps.targetReader.userExists).not.toHaveBeenCalled();
  });

  it('rejects following a non-existent target and never writes', async () => {
    const deps = createDeps();
    deps.targetReader.userExists.mockResolvedValue(false);

    await expect(
      new FollowUserUseCase(deps).execute({ followerId: FOLLOWER, targetUserId: TARGET }),
    ).rejects.toBeInstanceOf(ProfileUserNotFoundError);
    expect(deps.followWriter.follow).not.toHaveBeenCalled();
  });
});

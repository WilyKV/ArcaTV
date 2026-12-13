import { describe, expect, it, jest } from '@jest/globals';

import { UnfollowUserUseCase } from './unfollow-user.use-case.js';

const FOLLOWER = 'user-1';
const TARGET = 'user-2';

function createDeps() {
  return {
    followWriter: { unfollow: jest.fn<(a: string, b: string) => Promise<void>>() },
  };
}

describe('UnfollowUserUseCase', () => {
  it('delegates to the writer with follower and target', async () => {
    const deps = createDeps();
    deps.followWriter.unfollow.mockResolvedValue(undefined);

    await new UnfollowUserUseCase(deps).execute({ followerId: FOLLOWER, targetUserId: TARGET });

    expect(deps.followWriter.unfollow).toHaveBeenCalledWith(FOLLOWER, TARGET);
  });

  it('is a no-op that never throws even when nothing is being followed', async () => {
    const deps = createDeps();
    deps.followWriter.unfollow.mockResolvedValue(undefined);

    await expect(
      new UnfollowUserUseCase(deps).execute({ followerId: FOLLOWER, targetUserId: TARGET }),
    ).resolves.toBeUndefined();
  });
});

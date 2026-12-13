/**
 * Backs `DELETE /profile/follows/:userId`. Idempotent: unfollowing someone
 * the caller doesn't follow (or themselves) is a silent no-op — the
 * repository's delete affects zero rows and never throws. No existence check
 * is needed: there is nothing to leak and nothing to fail.
 */

export interface UnfollowWriterPort {
  unfollow(followerId: string, followingId: string): Promise<void>;
}

export interface UnfollowUserUseCaseDeps {
  followWriter: UnfollowWriterPort;
}

export interface UnfollowUserInput {
  followerId: string;
  targetUserId: string;
}

export class UnfollowUserUseCase {
  constructor(private readonly deps: UnfollowUserUseCaseDeps) {}

  async execute(input: UnfollowUserInput): Promise<void> {
    await this.deps.followWriter.unfollow(input.followerId, input.targetUserId);
  }
}

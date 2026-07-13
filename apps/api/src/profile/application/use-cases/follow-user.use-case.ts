import { CannotFollowSelfError, ProfileUserNotFoundError } from '../../domain/errors.js';

/**
 * Backs `POST /profile/follows/:userId`. The follower is always
 * `@CurrentUser()`; the target is the path param. Two guards run before any
 * write: a user can never follow themselves (422), and the target must exist
 * (404, same shape whether the user is absent or soft-deleted —
 * anti-enumeration). The write itself is idempotent (the repository catches
 * the P2002 unique violation, ADR-0010), so re-following is a silent no-op.
 */

export interface FollowWriterPort {
  follow(followerId: string, followingId: string): Promise<void>;
}

export interface FollowTargetReaderPort {
  userExists(userId: string): Promise<boolean>;
}

export interface FollowUserUseCaseDeps {
  followWriter: FollowWriterPort;
  targetReader: FollowTargetReaderPort;
}

export interface FollowUserInput {
  followerId: string;
  targetUserId: string;
}

export class FollowUserUseCase {
  constructor(private readonly deps: FollowUserUseCaseDeps) {}

  async execute(input: FollowUserInput): Promise<void> {
    if (input.followerId === input.targetUserId) {
      throw new CannotFollowSelfError();
    }
    if (!(await this.deps.targetReader.userExists(input.targetUserId))) {
      throw new ProfileUserNotFoundError();
    }
    await this.deps.followWriter.follow(input.followerId, input.targetUserId);
  }
}

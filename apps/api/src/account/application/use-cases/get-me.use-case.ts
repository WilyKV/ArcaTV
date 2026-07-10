import { UserNotFoundError } from '../../domain/errors.js';
import type { PublicUser } from '../../domain/public-user.js';

export interface GetMeUserRepositoryPort {
  findById(userId: string): Promise<PublicUser | null>;
}

export interface GetMeUseCaseDeps {
  userRepository: GetMeUserRepositoryPort;
}

/**
 * Resolves the currently authenticated user's public profile for
 * GET /api/v1/auth/me. `userId` comes from an already-verified access token
 * (JwtAuthGuard + @CurrentUser()), but the account it references may no
 * longer exist (e.g. soft-deleted after the token was issued) — that case
 * surfaces as `UserNotFoundError` rather than a thrown/undefined value.
 */
export class GetMeUseCase {
  constructor(private readonly deps: GetMeUseCaseDeps) {}

  async execute(userId: string): Promise<PublicUser> {
    const user = await this.deps.userRepository.findById(userId);
    if (user === null) {
      throw new UserNotFoundError();
    }

    return user;
  }
}

import { UserNotFoundError } from '../../domain/errors.js';
import type { PublicUser } from '../../domain/public-user.js';

export interface GetMeUserRepositoryPort {
  findById(userId: string): Promise<(PublicUser & { isAdmin: boolean; twoFactorEnabled: boolean }) | null>;
}

export interface GetMeCloudAccessPolicyPort {
  isCloudEnabled(email: string, isAdmin?: boolean): boolean;
}

export interface GetMeUseCaseDeps {
  userRepository: GetMeUserRepositoryPort;
  cloudAccessPolicy: GetMeCloudAccessPolicyPort;
}

/** Public profile plus the admin flag and derived cloud-access entitlement (never persisted). */
export type MeResult = PublicUser & { isAdmin: boolean; twoFactorEnabled: boolean; cloudEnabled: boolean };

/**
 * Resolves the currently authenticated user's public profile for
 * GET /api/v1/auth/me. `userId` comes from an already-verified access token
 * (JwtAuthGuard + @CurrentUser()), but the account it references may no
 * longer exist (e.g. soft-deleted after the token was issued) — that case
 * surfaces as `UserNotFoundError` rather than a thrown/undefined value.
 */
export class GetMeUseCase {
  constructor(private readonly deps: GetMeUseCaseDeps) {}

  async execute(userId: string): Promise<MeResult> {
    const user = await this.deps.userRepository.findById(userId);
    if (user === null) {
      throw new UserNotFoundError();
    }

    return { ...user, cloudEnabled: this.deps.cloudAccessPolicy.isCloudEnabled(user.email, user.isAdmin) };
  }
}

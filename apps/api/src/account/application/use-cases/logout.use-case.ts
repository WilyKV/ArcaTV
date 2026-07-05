import type { RefreshTokenHasherPort as LogoutRefreshTokenHasherPort } from '../ports/refresh-token-hasher.port.js';

export interface LogoutRefreshTokenRepositoryPort {
  findByTokenHash(hash: string): Promise<{ id: string; revokedAt: Date | null } | null>;
  revoke(id: string, patch?: { replacedByTokenId?: string }): Promise<void>;
}

export interface LogoutUseCaseDeps {
  refreshTokenRepository: LogoutRefreshTokenRepositoryPort;
  refreshTokenHasher: LogoutRefreshTokenHasherPort;
}

/**
 * Revokes the presented refresh token. Idempotent: an unknown or
 * already-revoked token is a silent no-op rather than an error, so logging
 * out twice (or with a stale cookie) never fails.
 */
export class LogoutUseCase {
  constructor(private readonly deps: LogoutUseCaseDeps) {}

  async execute(input: { refreshToken: string }): Promise<void> {
    const tokenHash = this.deps.refreshTokenHasher.hash(input.refreshToken);
    const stored = await this.deps.refreshTokenRepository.findByTokenHash(tokenHash);

    if (stored === null || stored.revokedAt !== null) {
      return;
    }

    await this.deps.refreshTokenRepository.revoke(stored.id, {});
  }
}

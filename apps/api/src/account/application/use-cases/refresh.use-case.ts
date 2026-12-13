import { RefreshTokenInvalidError, RefreshTokenReusedError } from '../../domain/errors.js';
import type { RefreshTokenRecord } from '../../domain/refresh-token.record.js';
import { RefreshTokenRotationPolicy } from '../../domain/refresh-token-rotation-policy.js';
import type { RefreshTokenHasherPort } from '../ports/refresh-token-hasher.port.js';

export interface RefreshTokenRepositoryPort {
  findByTokenHash(hash: string): Promise<RefreshTokenRecord | null>;
  /**
   * Atomically inserts the rotated child token and revokes the stale parent
   * in a single DB transaction, guarded by `WHERE id = staleTokenId AND
   * revokedAt IS NULL`. Must reject (propagating reuse detection) instead of
   * succeeding when a concurrent request has already rotated the same stale
   * token (InitialPrompt.md §10).
   */
  rotate(input: {
    staleTokenId: string;
    userId: string;
    sessionVersion: number;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<{ id: string }>;
  revokeFamily(familyId: string): Promise<void>;
}

export interface RefreshTokenServicePort {
  signAccessToken(userId: string, sessionVersion: number): { token: string; expiresIn: number };
  generateRefreshToken(): { token: string; expiresAt: Date };
}

export interface RefreshClockPort {
  now(): Date;
}

export interface RefreshUseCaseDeps {
  refreshTokenRepository: RefreshTokenRepositoryPort;
  refreshTokenHasher: RefreshTokenHasherPort;
  tokenService: RefreshTokenServicePort;
  clock: RefreshClockPort;
}

export interface RefreshResult {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

/**
 * Rotates a valid refresh token into a new access/refresh pair. Detects
 * replay of an already-rotated (revoked) token and revokes the whole token
 * family as a theft signal (InitialPrompt.md §10).
 */
export class RefreshUseCase {
  private readonly rotationPolicy = new RefreshTokenRotationPolicy();

  constructor(private readonly deps: RefreshUseCaseDeps) {}

  async execute(input: { refreshToken: string }): Promise<RefreshResult> {
    const now = this.deps.clock.now();
    const tokenHash = this.deps.refreshTokenHasher.hash(input.refreshToken);
    const stored = await this.deps.refreshTokenRepository.findByTokenHash(tokenHash);

    if (stored === null) {
      throw new RefreshTokenInvalidError();
    }

    const decision = this.rotationPolicy.evaluate(stored, now);

    if (decision.outcome === 'expired' || decision.outcome === 'invalid') {
      throw new RefreshTokenInvalidError();
    }

    if (decision.outcome === 'reuse-detected') {
      await this.deps.refreshTokenRepository.revokeFamily(decision.familyId);
      throw new RefreshTokenReusedError(decision.familyId);
    }

    return this.rotate(stored);
  }

  private async rotate(current: RefreshTokenRecord): Promise<RefreshResult> {
    const { token: accessToken, expiresIn } = this.deps.tokenService.signAccessToken(current.userId, current.sessionVersion);
    const { token: refreshToken, expiresAt } = this.deps.tokenService.generateRefreshToken();
    const tokenHash = this.deps.refreshTokenHasher.hash(refreshToken);

    await this.deps.refreshTokenRepository.rotate({
      staleTokenId: current.id,
      userId: current.userId,
      sessionVersion: current.sessionVersion,
      familyId: current.familyId,
      tokenHash,
      expiresAt,
    });

    return { accessToken, expiresIn, refreshToken };
  }
}

import { randomBytes } from 'node:crypto';

import type { JwtService } from '@nestjs/jwt';

export interface JwtTokenServiceConfig {
  accessTokenTtlSeconds: number;
  refreshTokenTtlMs: number;
  /**
   * Lazily resolved so a missing JWT_ACCESS_SECRET only fails the first time
   * a token is actually signed, not at module bootstrap — other modules
   * (e.g. health checks) must be able to start even when auth isn't
   * configured yet.
   */
  getAccessTokenSecret: () => string;
}

/**
 * Issues short-lived signed access tokens (JWT, via @nestjs/jwt) and opaque
 * random refresh tokens. The refresh token is never a JWT: it is a random
 * value whose hash is the only thing ever persisted (see
 * Sha256RefreshTokenHasher), so it carries no inspectable claims.
 */
export class JwtTokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: JwtTokenServiceConfig,
  ) {}

  signAccessToken(userId: string, sessionVersion: number): { token: string; expiresIn: number } {
    const token = this.jwtService.sign(
      { sub: userId, sessionVersion },
      { secret: this.config.getAccessTokenSecret(), expiresIn: this.config.accessTokenTtlSeconds },
    );
    return { token, expiresIn: this.config.accessTokenTtlSeconds };
  }

  generateRefreshToken(): { token: string; expiresAt: Date } {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.refreshTokenTtlMs);
    return { token, expiresAt };
  }
}

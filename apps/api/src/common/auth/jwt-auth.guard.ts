import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

import { IS_PUBLIC_KEY } from './public.decorator.js';

interface JwtAccessTokenPayload {
  sub: string;
}

/**
 * Global fail-closed guard (registered as `APP_GUARD` in app.module.ts):
 * every route requires a valid `Authorization: Bearer <token>` unless
 * marked `@Public()`. Verification reuses the plain `JwtService` (no
 * `JwtModule.register()`), mirroring `AccountModule`'s pattern so a missing
 * `JWT_ACCESS_SECRET` only breaks actual requests, never module bootstrap.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractBearerToken(request.headers.authorization);
    if (token === undefined) {
      throw new UnauthorizedException('Missing or malformed Authorization header');
    }

    await this.verifyAndAttachUser(request, token);
    return true;
  }

  private async verifyAndAttachUser(request: Request, token: string): Promise<void> {
    try {
      const secret = this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
      const payload = await this.jwtService.verifyAsync<JwtAccessTokenPayload>(token, {
        secret,
        algorithms: ['HS256'],
      });
      (request as Request & { user: { userId: string } }).user = { userId: payload.sub };
    } catch {
      // Deliberately swallow the underlying error (expired/invalid
      // signature/wrong algorithm/secret-resolution failure alike) —
      // fail-closed with one generic 401, never leak *why* verification
      // failed, never let a ConfigService misconfiguration surface as an
      // unhandled 500.
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }

  private extractBearerToken(header: string | undefined): string | undefined {
    const [scheme, token] = (header ?? '').split(' ');
    return scheme === 'Bearer' && token ? token : undefined;
  }
}

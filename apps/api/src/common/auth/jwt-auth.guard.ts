import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

import { EmailAllowlistPolicy } from '../../account/domain/email-allowlist-policy.js';
import { IS_PUBLIC_KEY, PUBLIC_WHEN_UNRESTRICTED, type PublicRouteAccess } from './public.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';

interface JwtAccessTokenPayload {
  sub: string;
  sessionVersion?: number;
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
  private readonly allowedEmails: EmailAllowlistPolicy;

  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {
    this.allowedEmails = EmailAllowlistPolicy.fromCsv(config.get<string>('AUTH_ALLOWED_EMAILS'));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const publicAccess = this.reflector.getAllAndOverride<PublicRouteAccess>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (publicAccess === true || (publicAccess === PUBLIC_WHEN_UNRESTRICTED && !this.allowedEmails.isRestricted())) {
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
      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new UnauthorizedException();
      }
      const session = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { email: true, sessionVersion: true, deletedAt: true },
      });
      // Tokens issued before the migration belong to version zero.
      if (session === null || session.deletedAt !== null || session.sessionVersion !== (payload.sessionVersion ?? 0)) {
        throw new UnauthorizedException();
      }
      if (!this.allowedEmails.isAllowed(session.email)) throw new UnauthorizedException();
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

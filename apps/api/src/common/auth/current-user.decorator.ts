import { UnauthorizedException, createParamDecorator, type ExecutionContext } from '@nestjs/common';

interface RequestWithUser {
  user?: { userId: string } | null;
}

/**
 * Extracts `request.user.userId` — set by `JwtAuthGuard` from the JWT's
 * `sub` claim. Exported as a standalone function so it can be unit-tested
 * without spinning up an HTTP request (see NestJS docs on custom decorators).
 */
export function currentUserParamFactory(_data: unknown, ctx: ExecutionContext): string {
  const request = ctx.switchToHttp().getRequest<RequestWithUser>();
  if (!request.user) {
    // Defense in depth: unreachable on any route the global JwtAuthGuard
    // actually let through, but fails closed with a clear signal instead of
    // letting a controller crash confusingly downstream.
    throw new UnauthorizedException('No authenticated user on request');
  }
  return request.user.userId;
}

export const CurrentUser = createParamDecorator(currentUserParamFactory);

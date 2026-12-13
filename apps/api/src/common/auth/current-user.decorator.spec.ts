import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from '@jest/globals';

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER
// ============================================================================
// `@CurrentUser()` does not exist yet. This spec is RED until you create:
//
//   apps/api/src/common/auth/current-user.decorator.ts
//
//     export function currentUserParamFactory(
//       _data: unknown,
//       ctx: ExecutionContext,
//     ): string {
//       const request = ctx
//         .switchToHttp()
//         .getRequest<{ user?: { userId: string } }>();
//       if (!request.user) {
//         // Defense in depth: should be unreachable on any route the global
//         // JwtAuthGuard actually let through (it is the only thing that ever
//         // sets req.user, and every non-@Public route requires it) — but a
//         // decorator that silently returns `undefined` here would let a
//         // controller crash confusingly downstream instead of failing
//         // closed with a clear, obvious signal.
//         throw new UnauthorizedException('No authenticated user on request');
//       }
//       return request.user.userId;
//     }
//
//     export const CurrentUser = createParamDecorator(currentUserParamFactory);
//
// `currentUserParamFactory` MUST be exported as a standalone named function
// (not only wrapped inline in `createParamDecorator(...)`) — this is the
// NestJS-documented way to unit-test a custom param decorator's logic without
// spinning up an HTTP request (see
// https://docs.nestjs.com/custom-decorators#passing-data): the decorator
// factory itself is opaque to direct invocation, but the plain function
// behind it is not.
//
// `JwtAuthGuard` is expected to set `request.user = { userId }` (from the
// JWT's `sub` claim) — see jwt-auth.guard.spec.ts — so this decorator's
// `request.user.userId` read matches that exact shape.
// ============================================================================

import { currentUserParamFactory } from './current-user.decorator.js';

function createContext(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({}),
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
}

describe('CurrentUser decorator', () => {
  describe('currentUserParamFactory', () => {
    it('should return the userId when request.user is set by the auth guard', () => {
      const context = createContext({ user: { userId: 'user-123' } });

      const result = currentUserParamFactory(undefined, context);

      expect(result).toBe('user-123');
    });

    it('should return exactly the userId string, not the whole user object', () => {
      const context = createContext({ user: { userId: 'user-456' } });

      const result = currentUserParamFactory(undefined, context);

      expect(result).toBe('user-456');
      expect(result).not.toEqual({ userId: 'user-456' });
    });

    it('should throw UnauthorizedException when request.user is missing', () => {
      const context = createContext({});

      expect(() => currentUserParamFactory(undefined, context)).toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException when request.user is null', () => {
      const context = createContext({ user: null });

      expect(() => currentUserParamFactory(undefined, context)).toThrow(UnauthorizedException);
    });

    it('should ignore the `data` argument passed by @CurrentUser(data) — this decorator takes no sub-property', () => {
      const context = createContext({ user: { userId: 'user-789' } });

      const result = currentUserParamFactory('irrelevant-data-argument', context);

      expect(result).toBe('user-789');
    });
  });
});

import { UnauthorizedException, Controller, Get, type ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { JwtService } from '@nestjs/jwt';
import { describe, expect, it, jest } from '@jest/globals';

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER
// ============================================================================
// `JwtAuthGuard` does not exist yet. This spec (and current-user.decorator.spec.ts,
// public.decorator.spec.ts, and apps/api/test/auth-guard.e2e-spec.ts) are RED
// until you create the following, under apps/api/src/common/auth/:
//
//   public.decorator.ts        — see public.decorator.spec.ts
//   current-user.decorator.ts  — see current-user.decorator.spec.ts
//   jwt-auth.guard.ts          — this file
//
// Suggested `jwt-auth.guard.ts` contract (matches every test below):
//
//   @Injectable()
//   export class JwtAuthGuard implements CanActivate {
//     constructor(
//       private readonly jwtService: JwtService,
//       private readonly config: ConfigService,
//       private readonly reflector: Reflector,
//     ) {}
//
//     async canActivate(context: ExecutionContext): Promise<boolean> {
//       const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
//         context.getHandler(),
//         context.getClass(),
//       ]);
//       if (isPublic) return true;
//
//       const request = context.switchToHttp().getRequest<Request>();
//       const token = this.extractBearerToken(request.headers.authorization);
//       if (token === undefined) {
//         throw new UnauthorizedException('Missing or malformed Authorization header');
//       }
//
//       try {
//         const secret = this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
//         const payload = await this.jwtService.verifyAsync<{ sub: string }>(token, {
//           secret,
//           algorithms: ['HS256'],
//         });
//         (request as Request & { user: { userId: string } }).user = { userId: payload.sub };
//         return true;
//       } catch {
//         // Deliberately swallow the underlying error (expired/invalid
//         // signature/wrong algorithm/secret-resolution failure alike) —
//         // fail-closed with one generic 401, never leak *why* verification
//         // failed, never let a ConfigService misconfiguration surface as an
//         // unhandled 500.
//         throw new UnauthorizedException('Invalid or expired access token');
//       }
//     }
//
//     private extractBearerToken(header: string | undefined): string | undefined {
//       const [scheme, token] = (header ?? '').split(' ');
//       return scheme === 'Bearer' && token ? token : undefined;
//     }
//   }
//
// Wire it up as a GLOBAL guard in apps/api/src/app.module.ts:
//
//   providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }]
//
// (import { APP_GUARD } from '@nestjs/core'). `JwtService`/`ConfigService`
// are already available (JwtService: see account.module.ts's plain
// `new JwtService()` provider — mirror that same "no JwtModule.register()"
// approach here so a missing JWT_ACCESS_SECRET only breaks actual
// requests, never module bootstrap; ConfigService: already global via
// `ConfigModule.forRoot({ isGlobal: true, ... })` in app.module.ts).
//
// Then mark EVERY one of these EXISTING routes @Public() (retro-compat,
// non-negotiable — see auth-guard.e2e-spec.ts's non-regression suite):
//   - HealthController (GET /health)               -> class-level @Public()
//   - AccountController: register, login, refresh, logout (POST /auth/*)
//                                                    -> class-level @Public()
//     (all four are public: register/login obviously so; refresh/logout
//     authenticate via the `refresh_token` cookie, not a bearer access
//     token, so they must stay reachable with no Authorization header too)
//   - CatalogController: search, getShow, getMovie (GET /catalog/*)
//                                                    -> class-level @Public()
// Any NEW route added without @Public() is protected by default (fail-closed) —
// this is the whole point of making the guard global via APP_GUARD.
// ============================================================================

import { IS_PUBLIC_KEY, PUBLIC_WHEN_UNRESTRICTED, Public, type PublicRouteAccess } from './public.decorator.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const prisma = {
  user: { findUnique: jest.fn(() => Promise.resolve({ sessionVersion: 0, deletedAt: null })) },
} as unknown as PrismaService;

interface FakeRequest {
  headers: Record<string, string | undefined>;
  user?: { userId: string };
}

function createContext(options: {
  authorizationHeader?: string | undefined;
  handler?: () => void;
  klass?: new (...args: never[]) => unknown;
}): { context: ExecutionContext; request: FakeRequest } {
  const handler = options.handler ?? function sampleHandler(): void {};
  const klass = options.klass ?? class SampleClass {};
  const request: FakeRequest = { headers: { authorization: options.authorizationHeader } };

  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({}),
      getNext: () => undefined,
    }),
    getHandler: () => handler,
    getClass: () => klass,
  } as unknown as ExecutionContext;

  return { context, request };
}

/**
 * Matches the payload JwtTokenService signs (`{ sub: userId }`) and this
 * guard verifies. `iat`/`exp` are optional here (real `jsonwebtoken`
 * verification always adds them) purely so one test below can assert the
 * guard extracts ONLY `sub` onto `request.user`, ignoring the rest.
 */
type VerifyAsyncFn = (
  token: string,
  options: { secret: string; algorithms: string[] },
) => Promise<{ sub: string; iat?: number; exp?: number }>;

function createMockDeps(): {
  jwtService: { verifyAsync: jest.Mock<VerifyAsyncFn> };
  config: { get: jest.Mock<() => string | undefined>; getOrThrow: jest.Mock<(key: string) => string> };
  reflector: { getAllAndOverride: jest.Mock<(key: string, targets: unknown[]) => PublicRouteAccess> };
} {
  return {
    jwtService: { verifyAsync: jest.fn<VerifyAsyncFn>() },
    config: {
      get: jest.fn<() => string | undefined>(),
      getOrThrow: jest.fn<(key: string) => string>().mockReturnValue('test-access-secret'),
    },
    reflector: {
      getAllAndOverride: jest
        .fn<(key: string, targets: unknown[]) => PublicRouteAccess>()
        .mockReturnValue(false),
    },
  };
}

function buildGuard(deps: ReturnType<typeof createMockDeps>): JwtAuthGuard {
  return new JwtAuthGuard(
    deps.jwtService as unknown as JwtService,
    deps.config as unknown as ConfigService,
    deps.reflector as unknown as Reflector,
    prisma,
  );
}

describe('JwtAuthGuard', () => {
  describe('when the route is marked @Public (via Reflector)', () => {
    it('should allow the request without ever calling jwtService.verifyAsync', async () => {
      const deps = createMockDeps();
      deps.reflector.getAllAndOverride.mockReturnValue(true);
      const guard = buildGuard(deps);
      const { context } = createContext({});

      const result = await guard.canActivate(context);

      expect(result).toBe(true);
      expect(deps.jwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it('should allow the request even when no Authorization header is present at all', async () => {
      const deps = createMockDeps();
      deps.reflector.getAllAndOverride.mockReturnValue(true);
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: undefined });

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });
  });

  it('requires a session for the catalogue when the instance has an email allowlist', async () => {
    const deps = createMockDeps();
    deps.config.get.mockReturnValue('invited@example.test');
    deps.reflector.getAllAndOverride.mockReturnValue(PUBLIC_WHEN_UNRESTRICTED);
    const { context } = createContext({});

    await expect(buildGuard(deps).canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('keeps an unrestricted instance’s catalogue accessible without a session', async () => {
    const deps = createMockDeps();
    deps.reflector.getAllAndOverride.mockReturnValue(PUBLIC_WHEN_UNRESTRICTED);
    const { context } = createContext({});

    await expect(buildGuard(deps).canActivate(context)).resolves.toBe(true);
  });

  describe('Reflector wiring', () => {
    it('should query getAllAndOverride with IS_PUBLIC_KEY against both the handler and the class', async () => {
      const deps = createMockDeps();
      deps.reflector.getAllAndOverride.mockReturnValue(true);
      const guard = buildGuard(deps);
      function markerHandler(): void {
        /* marker function reference, asserted below */
      }
      class MarkerClass {}
      const { context } = createContext({ handler: markerHandler, klass: MarkerClass });

      await guard.canActivate(context);

      expect(deps.reflector.getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [
        markerHandler,
        MarkerClass,
      ]);
    });
  });

  describe('fail-closed: missing or malformed Authorization header', () => {
    it('should throw UnauthorizedException when the Authorization header is absent', async () => {
      const deps = createMockDeps();
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: undefined });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(deps.jwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it('should throw UnauthorizedException when the Authorization header does not use the Bearer scheme', async () => {
      const deps = createMockDeps();
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Basic dXNlcjpwYXNz' });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(deps.jwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it("should throw UnauthorizedException when the header is exactly 'Bearer' with no token value", async () => {
      const deps = createMockDeps();
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Bearer' });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(deps.jwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it('should throw UnauthorizedException when the header is a malformed, non-JWT-shaped bearer value', async () => {
      const deps = createMockDeps();
      deps.jwtService.verifyAsync.mockRejectedValue(new Error('jwt malformed'));
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Bearer not-a-real-jwt-token' });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('secret resolution and algorithm restriction', () => {
    it('should resolve the verification secret via ConfigService.getOrThrow("JWT_ACCESS_SECRET") — the same secret JwtTokenService signs with', async () => {
      const deps = createMockDeps();
      deps.jwtService.verifyAsync.mockResolvedValue({ sub: 'user-1' });
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Bearer a.b.c' });

      await guard.canActivate(context);

      expect(deps.config.getOrThrow).toHaveBeenCalledWith('JWT_ACCESS_SECRET');
    });

    it('should verify the token restricted to the HS256 algorithm only', async () => {
      const deps = createMockDeps();
      deps.jwtService.verifyAsync.mockResolvedValue({ sub: 'user-1' });
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Bearer a.b.c' });

      await guard.canActivate(context);

      expect(deps.jwtService.verifyAsync).toHaveBeenCalledWith(
        'a.b.c',
        expect.objectContaining({ secret: 'test-access-secret', algorithms: ['HS256'] }),
      );
    });

    it('should throw UnauthorizedException (fail-closed), never a raw 500, when the secret cannot be resolved', async () => {
      const deps = createMockDeps();
      deps.config.getOrThrow.mockImplementation(() => {
        throw new Error('JWT_ACCESS_SECRET is not set');
      });
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Bearer a.b.c' });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });

  describe('successful verification', () => {
    it('should allow the request (return true) once the token is verified', async () => {
      const deps = createMockDeps();
      deps.jwtService.verifyAsync.mockResolvedValue({ sub: 'user-42' });
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Bearer a.b.c' });

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it("should set request.user to { userId } extracted from the token's sub claim", async () => {
      const deps = createMockDeps();
      deps.jwtService.verifyAsync.mockResolvedValue({ sub: 'user-42' });
      const guard = buildGuard(deps);
      const { context, request } = createContext({ authorizationHeader: 'Bearer a.b.c' });

      await guard.canActivate(context);

      expect(request.user).toEqual({ userId: 'user-42' });
    });

    it('should never expose the raw JWT payload (only { userId }) on request.user', async () => {
      const deps = createMockDeps();
      deps.jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-42',
        iat: 1_700_000_000,
        exp: 1_700_000_900,
      });
      const guard = buildGuard(deps);
      const { context, request } = createContext({ authorizationHeader: 'Bearer a.b.c' });

      await guard.canActivate(context);

      expect(request.user).toEqual({ userId: 'user-42' });
      expect(request.user).not.toHaveProperty('iat');
      expect(request.user).not.toHaveProperty('exp');
    });
  });

  describe('invalid signature / expired token', () => {
    it('should throw UnauthorizedException when verifyAsync rejects with an invalid-signature error', async () => {
      const deps = createMockDeps();
      deps.jwtService.verifyAsync.mockRejectedValue(new Error('invalid signature'));
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Bearer tampered.token.value' });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('should throw UnauthorizedException when verifyAsync rejects with an expired-token error', async () => {
      const deps = createMockDeps();
      const expiredError = new Error('jwt expired');
      expiredError.name = 'TokenExpiredError';
      deps.jwtService.verifyAsync.mockRejectedValue(expiredError);
      const guard = buildGuard(deps);
      const { context } = createContext({ authorizationHeader: 'Bearer expired.token.value' });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('should not leave request.user set when verification fails', async () => {
      const deps = createMockDeps();
      deps.jwtService.verifyAsync.mockRejectedValue(new Error('invalid signature'));
      const guard = buildGuard(deps);
      const { context, request } = createContext({ authorizationHeader: 'Bearer tampered.token.value' });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(request.user).toBeUndefined();
    });
  });

  // --------------------------------------------------------------------------
  // End-to-end wiring against the REAL Public decorator + a REAL Reflector
  // (no mocked getAllAndOverride here) — proves the guard and decorator agree
  // on the metadata contract, not just that each one independently does what
  // its own isolated unit tests say.
  // --------------------------------------------------------------------------
  describe('integration with the real @Public() decorator and a real Reflector', () => {
    @Controller('integration-demo')
    class PublicDemoController {
      @Public()
      @Get('open')
      openHandler(this: void): void {
        /* no-op fixture handler */
      }

      @Get('locked')
      lockedHandler(this: void): void {
        /* no-op fixture handler: intentionally NOT @Public() */
      }
    }

    it('should allow a request to a @Public()-decorated handler without ever calling jwtService.verifyAsync', async () => {
      const jwtService = { verifyAsync: jest.fn() };
      const config = { get: jest.fn(), getOrThrow: jest.fn().mockReturnValue('test-access-secret') };
      const guard = new JwtAuthGuard(
        jwtService as unknown as JwtService,
        config as unknown as ConfigService,
        new Reflector(),
        prisma,
      );
      const { context } = createContext({
        handler: PublicDemoController.prototype.openHandler,
        klass: PublicDemoController,
      });

      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it('should reject (401) a request to a non-@Public() handler, with no token, using a real Reflector', async () => {
      const jwtService = { verifyAsync: jest.fn() };
      const config = { get: jest.fn(), getOrThrow: jest.fn().mockReturnValue('test-access-secret') };
      const guard = new JwtAuthGuard(
        jwtService as unknown as JwtService,
        config as unknown as ConfigService,
        new Reflector(),
        prisma,
      );
      const { context } = createContext({
        handler: PublicDemoController.prototype.lockedHandler,
        klass: PublicDemoController,
      });

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    });
  });
});

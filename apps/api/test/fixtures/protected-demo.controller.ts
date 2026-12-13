import { Controller, Get, Module } from '@nestjs/common';

// ============================================================================
// TEST FIXTURE — NOT PRODUCTION CODE.
// ============================================================================
// Lives under apps/api/test/ (not src/), matched by neither
// jest.config.cjs's `src/**/*.spec.ts` nor jest.integration.config.cjs's
// `test/**/*.e2e-spec.ts` / `test/**/*.integration-spec.ts` — so it is never
// itself collected as a test suite, only ever imported BY one
// (auth-guard.e2e-spec.ts).
//
// Anticipates the future tracking module mentioned in the JwtAuthGuard task:
// a minimal stand-in "protected route that isn't @Public" so the guard's
// fail-closed default can be proven end-to-end (401 without a token, 200
// with a valid one) WITHOUT touching any real production controller or
// app.module.ts. `ProtectedDemoModule` is mounted ALONGSIDE (not inside)
// `AppModule` in the test's `TestingModule` — a Nest `APP_GUARD` provider
// applies to the entire application graph regardless of which module
// registers it (see NestJS docs on global guards), so once `JwtAuthGuard` is
// wired as `APP_GUARD` in app.module.ts, this fixture's routes are governed
// by the exact same guard instance/config as every real route.
//
// NOTE FOR THE GREEN-PHASE DEVELOPER: `@CurrentUser()` and `@Public()` are
// imported straight from the real (not-yet-existing) production location —
// see jwt-auth.guard.spec.ts / current-user.decorator.spec.ts /
// public.decorator.spec.ts for their exact expected contracts. This fixture
// does not need any change once those exist; it only needs the imports below
// to resolve.
// ============================================================================
import { CurrentUser } from '../../src/common/auth/current-user.decorator.js';
import { Public } from '../../src/common/auth/public.decorator.js';

@Controller('demo')
export class ProtectedDemoController {
  // Deliberately NOT @Public(): this is the "future tracking route" stand-in
  // that must be fail-closed by default (401 with no/invalid token, 200 with
  // a valid one), through @CurrentUser() to thread the authenticated userId
  // back out.
  @Get('protected')
  getProtected(@CurrentUser() userId: string): { userId: string } {
    return { userId };
  }

  // Explicit @Public() on a route that has nothing to do with health/auth/
  // catalog — proves the decorator itself (not just the pre-existing public
  // routes) bypasses the global guard.
  @Public()
  @Get('public')
  getPublic(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [ProtectedDemoController] })
export class ProtectedDemoModule {}

import { Controller, Get } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from '@jest/globals';

// ============================================================================
// NOTE FOR THE GREEN-PHASE DEVELOPER
// ============================================================================
// Neither `@Public()` nor `IS_PUBLIC_KEY` exist yet. This spec is RED until
// you create:
//
//   apps/api/src/common/auth/public.decorator.ts
//
//     export const IS_PUBLIC_KEY = 'isPublic';
//     export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
//
// `IS_PUBLIC_KEY` MUST be a named export (not just used internally) — the
// future `JwtAuthGuard` reads it via `Reflector.getAllAndOverride(IS_PUBLIC_KEY,
// [context.getHandler(), context.getClass()])` (see jwt-auth.guard.spec.ts),
// and this spec asserts the exact metadata key/value the decorator writes,
// using a real `Reflector` (no guard involved) so both files agree on the
// wire contract between decorator and guard.
// ============================================================================

import { IS_PUBLIC_KEY, Public } from './public.decorator.js';

describe('Public decorator', () => {
  describe('applied to a controller method', () => {
    class SampleController {
      @Public()
      publicHandler(): void {
        /* no-op fixture handler */
      }

      protectedHandler(): void {
        /* no-op fixture handler: intentionally NOT decorated */
      }
    }

    it('should set the isPublic metadata to true on the decorated method', () => {
      const reflector = new Reflector();

      const metadata = reflector.get<boolean | undefined>(
        IS_PUBLIC_KEY,
        SampleController.prototype.publicHandler,
      );

      expect(metadata).toBe(true);
    });

    it('should leave a non-decorated method with no isPublic metadata', () => {
      const reflector = new Reflector();

      const metadata = reflector.get<boolean | undefined>(
        IS_PUBLIC_KEY,
        SampleController.prototype.protectedHandler,
      );

      expect(metadata).toBeUndefined();
    });
  });

  describe('applied to a whole controller class', () => {
    @Public()
    @Controller('public-demo')
    class PublicController {
      @Get()
      handler(): void {
        /* no-op fixture handler */
      }
    }

    @Controller('protected-demo')
    class NonPublicController {
      @Get()
      handler(): void {
        /* no-op fixture handler */
      }
    }

    it('should set the isPublic metadata to true on the decorated class', () => {
      const reflector = new Reflector();

      const metadata = reflector.get<boolean | undefined>(IS_PUBLIC_KEY, PublicController);

      expect(metadata).toBe(true);
    });

    it('should leave a non-decorated class with no isPublic metadata', () => {
      const reflector = new Reflector();

      const metadata = reflector.get<boolean | undefined>(IS_PUBLIC_KEY, NonPublicController);

      expect(metadata).toBeUndefined();
    });
  });

  describe('getAllAndOverride semantics used by JwtAuthGuard', () => {
    // The future guard reads BOTH the handler and the class in one call via
    // `getAllAndOverride`, letting a method-level @Public() override a
    // class-level absence (or vice-versa) — this test locks in that a
    // method-level decorator is visible through that exact API, since the
    // guard never calls `.get(...)` directly.
    @Controller('mixed-demo')
    class MixedController {
      @Public()
      @Get('public')
      publicHandler(): void {
        /* no-op fixture handler */
      }

      @Get('protected')
      protectedHandler(): void {
        /* no-op fixture handler */
      }
    }

    it('should be discoverable via Reflector.getAllAndOverride([handler, class]) for a @Public() method', () => {
      const reflector = new Reflector();

      const isPublic = reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        MixedController.prototype.publicHandler,
        MixedController,
      ]);

      expect(isPublic).toBe(true);
    });

    it('should resolve to undefined via getAllAndOverride([handler, class]) when neither is decorated', () => {
      const reflector = new Reflector();

      const isPublic = reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
        MixedController.prototype.protectedHandler,
        MixedController,
      ]);

      expect(isPublic).toBeUndefined();
    });
  });
});

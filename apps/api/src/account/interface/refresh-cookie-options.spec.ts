import { describe, expect, it } from '@jest/globals';

import {
  buildRefreshTokenCookieOptions,
  REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
} from './refresh-cookie-options.js';

/**
 * Contract under test (production code not yet written — RED phase):
 *
 *   export const REFRESH_TOKEN_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
 *   export function buildRefreshTokenCookieOptions(
 *     nodeEnv: string | undefined,
 *   ): CookieOptions; // CookieOptions from 'express'
 *
 * Security intent: the httpOnly `refresh_token` cookie's `Secure` attribute
 * is currently hardcoded to `true` in account.controller.ts. That is correct
 * for prod/test but breaks session restore on `http://localhost` in dev,
 * because browsers silently refuse to persist a `Secure` cookie over plain
 * HTTP. `buildRefreshTokenCookieOptions` centralizes that env-dependent
 * decision so the controller stays dumb.
 *
 * FAIL-SAFE requirement: `secure` may be relaxed to `false` ONLY for the
 * explicit literal `'development'`. Every other input — `'production'`,
 * `'test'`, `undefined`, and any unrecognized string — must resolve to
 * `secure: true`. Defaulting to insecure would silently weaken production if
 * NODE_ENV were ever missing or misspelled, so "unknown" must always mean
 * "stay secure".
 */
describe('buildRefreshTokenCookieOptions', () => {
  describe('secure attribute', () => {
    it('should set secure to false when nodeEnv is "development"', () => {
      // Arrange
      const nodeEnv = 'development';

      // Act
      const options = buildRefreshTokenCookieOptions(nodeEnv);

      // Assert
      expect(options.secure).toBe(false);
    });

    it('should set secure to true when nodeEnv is "production"', () => {
      // Arrange
      const nodeEnv = 'production';

      // Act
      const options = buildRefreshTokenCookieOptions(nodeEnv);

      // Assert
      expect(options.secure).toBe(true);
    });

    it('should set secure to true when nodeEnv is "test"', () => {
      // Arrange
      const nodeEnv = 'test';

      // Act
      const options = buildRefreshTokenCookieOptions(nodeEnv);

      // Assert
      expect(options.secure).toBe(true);
    });

    it('should set secure to true when nodeEnv is undefined', () => {
      // Arrange
      const nodeEnv = undefined;

      // Act
      const options = buildRefreshTokenCookieOptions(nodeEnv);

      // Assert
      expect(options.secure).toBe(true);
    });

    it('should fail safe to secure: true when nodeEnv is an unrecognized value (e.g. "staging")', () => {
      // Arrange
      const nodeEnv = 'staging';

      // Act
      const options = buildRefreshTokenCookieOptions(nodeEnv);

      // Assert
      expect(options.secure).toBe(true);
    });
  });

  describe('invariants (must hold regardless of nodeEnv)', () => {
    const envs: Array<string | undefined> = [
      'development',
      'production',
      'test',
      undefined,
      'staging',
    ];

    it.each(envs)('should always set httpOnly to true when nodeEnv is %s', (nodeEnv) => {
      // Arrange / Act
      const options = buildRefreshTokenCookieOptions(nodeEnv);

      // Assert
      expect(options.httpOnly).toBe(true);
    });

    it.each(envs)('should always set sameSite to "lax" when nodeEnv is %s', (nodeEnv) => {
      // Arrange / Act
      const options = buildRefreshTokenCookieOptions(nodeEnv);

      // Assert
      expect(options.sameSite).toBe('lax');
    });

    it.each(envs)('should always set path to "/" when nodeEnv is %s', (nodeEnv) => {
      // Arrange / Act
      const options = buildRefreshTokenCookieOptions(nodeEnv);

      // Assert
      expect(options.path).toBe('/');
    });

    it.each(envs)(
      'should always set maxAge to REFRESH_TOKEN_COOKIE_MAX_AGE_MS when nodeEnv is %s',
      (nodeEnv) => {
        // Arrange / Act
        const options = buildRefreshTokenCookieOptions(nodeEnv);

        // Assert
        expect(options.maxAge).toBe(REFRESH_TOKEN_COOKIE_MAX_AGE_MS);
      },
    );
  });

  describe('REFRESH_TOKEN_COOKIE_MAX_AGE_MS', () => {
    it('should equal 30 days expressed in milliseconds', () => {
      // Arrange
      const thirtyDaysInMs = 30 * 24 * 60 * 60 * 1000;

      // Act / Assert
      expect(REFRESH_TOKEN_COOKIE_MAX_AGE_MS).toBe(thirtyDaysInMs);
    });
  });
});

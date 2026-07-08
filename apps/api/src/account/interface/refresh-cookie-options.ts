import type { CookieOptions } from 'express';

export const REFRESH_TOKEN_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Builds the `CookieOptions` for the httpOnly `refresh_token` cookie.
 *
 * `secure` is the only attribute that depends on the environment: browsers
 * silently refuse to persist a `Secure` cookie over plain `http://localhost`,
 * which breaks session restore in local dev. Everywhere else — including
 * when `nodeEnv` is missing or unrecognized — we fail safe and keep
 * `secure: true`, so a misconfigured or unset NODE_ENV can never silently
 * weaken production.
 */
export function buildRefreshTokenCookieOptions(nodeEnv: string | undefined): CookieOptions {
  return {
    httpOnly: true,
    secure: nodeEnv !== 'development',
    sameSite: 'lax',
    path: '/',
    maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
  };
}

import { SetMetadata } from '@nestjs/common';

/**
 * Metadata key read by `JwtAuthGuard` via
 * `Reflector.getAllAndOverride(IS_PUBLIC_KEY, [handler, class])` to decide
 * whether a route bypasses global JWT authentication.
 */
export const IS_PUBLIC_KEY = 'isPublic';
export const PUBLIC_WHEN_UNRESTRICTED = 'unrestricted';
export type PublicRouteAccess = boolean | typeof PUBLIC_WHEN_UNRESTRICTED;

/** Marks a handler or an entire controller as exempt from `JwtAuthGuard`. */
export const Public = (): ReturnType<typeof SetMetadata> => SetMetadata(IS_PUBLIC_KEY, true);

/** Exposes a route only on instances without an email allowlist. */
export const PublicWhenUnrestricted = (): ReturnType<typeof SetMetadata> =>
  SetMetadata(IS_PUBLIC_KEY, PUBLIC_WHEN_UNRESTRICTED);

/** Requires authentication for a handler inside a public controller. */
export const RequireAuth = (): ReturnType<typeof SetMetadata> => SetMetadata(IS_PUBLIC_KEY, false);

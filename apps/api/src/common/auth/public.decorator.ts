import { SetMetadata } from '@nestjs/common';

/**
 * Metadata key read by `JwtAuthGuard` via
 * `Reflector.getAllAndOverride(IS_PUBLIC_KEY, [handler, class])` to decide
 * whether a route bypasses global JWT authentication.
 */
export const IS_PUBLIC_KEY = 'isPublic';

/** Marks a handler or an entire controller as exempt from `JwtAuthGuard`. */
export const Public = (): ReturnType<typeof SetMetadata> => SetMetadata(IS_PUBLIC_KEY, true);

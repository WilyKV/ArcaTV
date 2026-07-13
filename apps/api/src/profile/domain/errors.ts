/**
 * Domain error vocabulary for the `profile` module — mirrors
 * apps/api/src/tracking/domain/errors.ts. Each class carries a stable,
 * machine-readable `code` and an explicit `this.name`, and never takes
 * caller-supplied input (anti-enumeration, OWASP A01).
 *
 * The `code` values are module-local literals (not added to a shared error
 * enum): these errors are internal to the profile feature and don't need a
 * cross-package client contract yet — same precedent as
 * `TrackedItemInvariantViolationError`.
 */

export class ProfileUserNotFoundError extends Error {
  readonly code = 'USER_NOT_FOUND';

  constructor() {
    super('No user was found.');
    this.name = 'ProfileUserNotFoundError';
  }
}

export class CannotFollowSelfError extends Error {
  readonly code = 'CANNOT_FOLLOW_SELF';

  constructor() {
    super('A user cannot follow themselves.');
    this.name = 'CannotFollowSelfError';
  }
}

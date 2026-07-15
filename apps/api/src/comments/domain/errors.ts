import { CommentErrorCode } from '@arcatv/shared';

/**
 * Domain error vocabulary for the `comments` module — mirrors
 * apps/api/src/ratings/domain/errors.ts: the class carries a stable,
 * machine-readable `code` matching `CommentErrorCode` (@arcatv/shared) and an
 * explicit `this.name`. The constructor never takes caller-supplied input
 * (anti-enumeration, OWASP A01): a "not found" response is byte-for-byte
 * identical whether the comment truly does not exist or belongs to another
 * user.
 */
export class CommentNotFoundError extends Error {
  readonly code = CommentErrorCode.COMMENT_NOT_FOUND;

  constructor() {
    super('No comment was found.');
    this.name = 'CommentNotFoundError';
  }
}

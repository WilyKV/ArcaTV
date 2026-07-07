import { RatingErrorCode } from '@bingelog/shared';

/**
 * Domain error vocabulary for the `ratings` module — mirrors
 * apps/api/src/tracking/domain/errors.ts: each class carries a stable,
 * machine-readable `code` matching `RatingErrorCode` (@bingelog/shared) and
 * an explicit `this.name`. Constructors never take caller-supplied input
 * (anti-enumeration, OWASP A01): a "not found" response is always
 * byte-for-byte identical whether the resource truly does not exist or
 * belongs to a different user.
 */

export class RatingNotFoundError extends Error {
  readonly code = RatingErrorCode.RATING_NOT_FOUND;

  constructor() {
    super('No rating was found.');
    this.name = 'RatingNotFoundError';
  }
}

export class RatingMediaNotFoundError extends Error {
  readonly code = RatingErrorCode.RATING_MEDIA_NOT_FOUND;

  constructor() {
    super('No matching title was found.');
    this.name = 'RatingMediaNotFoundError';
  }
}

export class RatingTargetNotFoundError extends Error {
  readonly code = RatingErrorCode.RATING_TARGET_NOT_FOUND;

  constructor() {
    super('No matching season/episode was found for that show.');
    this.name = 'RatingTargetNotFoundError';
  }
}

export class RatingProviderUnavailableError extends Error {
  readonly code = RatingErrorCode.RATING_PROVIDER_UNAVAILABLE;

  constructor(readonly retryable: boolean) {
    super('The TMDB provider is currently unavailable.');
    this.name = 'RatingProviderUnavailableError';
  }
}

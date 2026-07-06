import { describe, expect, it } from '@jest/globals';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * `apps/api/src/ratings/domain/errors.ts` does not exist yet — this whole
 * file is RED until it is created. Mirrors
 * apps/api/src/tracking/domain/errors.ts / favorites/domain/errors.ts /
 * lists/domain/errors.ts trait for trait: each class carries a stable,
 * machine-readable `code` matching `RatingErrorCode` (@bingelog/shared) and
 * an explicit `this.name`. Every `*_NOT_FOUND`-flavored error's constructor
 * never takes caller-supplied input (anti-enumeration, OWASP A01 / ADR-0009):
 * a 404 for "not found" and a 404 for "belongs to someone else" must be
 * byte-for-byte indistinguishable, both in status code AND in body shape.
 *
 * Suggested contract (apps/api/src/ratings/domain/errors.ts):
 *
 *   import { RatingErrorCode } from '@bingelog/shared';
 *
 *   export class RatingNotFoundError extends Error {
 *     readonly code = RatingErrorCode.RATING_NOT_FOUND;
 *     constructor() {
 *       super('No rating was found.');
 *       this.name = 'RatingNotFoundError';
 *     }
 *   }
 *
 *   export class RatingMediaNotFoundError extends Error {
 *     readonly code = RatingErrorCode.RATING_MEDIA_NOT_FOUND;
 *     constructor() {
 *       super('No matching title was found.');
 *       this.name = 'RatingMediaNotFoundError';
 *     }
 *   }
 *
 *   export class RatingTargetNotFoundError extends Error {
 *     readonly code = RatingErrorCode.RATING_TARGET_NOT_FOUND;
 *     constructor() {
 *       super('No matching season/episode was found for that show.');
 *       this.name = 'RatingTargetNotFoundError';
 *     }
 *   }
 *
 *   export class RatingProviderUnavailableError extends Error {
 *     readonly code = RatingErrorCode.RATING_PROVIDER_UNAVAILABLE;
 *     constructor(readonly retryable: boolean) {
 *       super('The TMDB provider is currently unavailable.');
 *       this.name = 'RatingProviderUnavailableError';
 *     }
 *   }
 * ============================================================================
 */

import {
  RatingMediaNotFoundError,
  RatingNotFoundError,
  RatingProviderUnavailableError,
  RatingTargetNotFoundError,
} from './errors.js';

describe('ratings domain errors', () => {
  describe('RatingNotFoundError', () => {
    it('should carry the RATING_NOT_FOUND code and an explicit name', () => {
      const error = new RatingNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('RATING_NOT_FOUND');
      expect(error.name).toBe('RatingNotFoundError');
    });

    it('should take no constructor arguments — anti-enumeration, message never varies with caller input', () => {
      expect(new RatingNotFoundError().message.length).toBeGreaterThan(0);
      expect(new RatingNotFoundError().message).toBe(new RatingNotFoundError().message);
    });
  });

  describe('RatingMediaNotFoundError', () => {
    it('should carry the RATING_MEDIA_NOT_FOUND code and an explicit name', () => {
      const error = new RatingMediaNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('RATING_MEDIA_NOT_FOUND');
      expect(error.name).toBe('RatingMediaNotFoundError');
    });
  });

  describe('RatingTargetNotFoundError', () => {
    it('should carry the RATING_TARGET_NOT_FOUND code and an explicit name', () => {
      const error = new RatingTargetNotFoundError();

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('RATING_TARGET_NOT_FOUND');
      expect(error.name).toBe('RatingTargetNotFoundError');
    });

    it('should be a DIFFERENT class/code than RatingMediaNotFoundError (media resolved vs. season/episode number missing)', () => {
      const target = new RatingTargetNotFoundError();
      const media = new RatingMediaNotFoundError();

      expect(target.code).not.toBe(media.code);
      expect(target).not.toBeInstanceOf(RatingMediaNotFoundError);
    });
  });

  describe('RatingProviderUnavailableError', () => {
    it('should carry the RATING_PROVIDER_UNAVAILABLE code, an explicit name, and expose retryable=true', () => {
      const error = new RatingProviderUnavailableError(true);

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe('RATING_PROVIDER_UNAVAILABLE');
      expect(error.name).toBe('RatingProviderUnavailableError');
      expect(error.retryable).toBe(true);
    });

    it('should expose retryable=false when constructed with false', () => {
      const error = new RatingProviderUnavailableError(false);

      expect(error.retryable).toBe(false);
    });
  });

  describe('anti-enumeration: RatingNotFoundError never varies by input (OWASP A01 / ADR-0009)', () => {
    it('produces byte-for-byte identical errors regardless of why the rating could not be found', () => {
      const first = new RatingNotFoundError();
      const second = new RatingNotFoundError();

      expect(first.message).toBe(second.message);
      expect(first.code).toBe(second.code);
      expect(first.name).toBe(second.name);
    });
  });
});

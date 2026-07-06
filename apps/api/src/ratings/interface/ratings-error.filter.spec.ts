import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Mirrors apps/api/src/tracking/interface/tracking-error.filter.ts /
 * apps/api/src/favorites/interface/favorites-error.filter.ts:
 *
 *   function statusFor(exception): number {
 *     RatingNotFoundError | RatingMediaNotFoundError | RatingTargetNotFoundError -> 404
 *     RatingProviderUnavailableError -> 503
 *   }
 *
 *   @Catch(RatingNotFoundError, RatingMediaNotFoundError, RatingTargetNotFoundError, RatingProviderUnavailableError)
 *   export class RatingsErrorFilter implements ExceptionFilter { ... }
 *
 * Registered via `@UseFilters(RatingsErrorFilter)` at the `RatingsController`
 * class level — never global, never via `APP_FILTER` — so other modules'
 * errors keep flowing through the app-wide `ProblemDetailsFilter`.
 *
 * Anti-enumeration (OWASP A01 / ADR-0009): there is deliberately NO distinct
 * forbidden/403 mapping anywhere in this filter. `RatingNotFoundError` is
 * thrown identically whether the resource truly doesn't exist or belongs to
 * a different user — this filter's job is only to map codes to statuses, it
 * has no way (and must never be given a way) to distinguish the two.
 * ============================================================================
 */

import {
  RatingMediaNotFoundError,
  RatingNotFoundError,
  RatingProviderUnavailableError,
  RatingTargetNotFoundError,
} from '../domain/errors.js';
import { RatingsErrorFilter } from './ratings-error.filter.js';

function createHost(url = '/api/v1/ratings/some-id'): {
  host: ArgumentsHost;
  status: jest.Mock;
  contentType: jest.Mock;
  send: jest.Mock;
} {
  const send = jest.fn();
  const contentType = jest.fn().mockReturnValue({ send });
  const status = jest.fn().mockReturnValue({ contentType });

  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url, method: 'GET' }),
    }),
  } as unknown as ArgumentsHost;

  return { host, status, contentType, send };
}

describe('RatingsErrorFilter', () => {
  describe('RatingNotFoundError', () => {
    it('maps to a 404 problem+json body with code RATING_NOT_FOUND', () => {
      const filter = new RatingsErrorFilter();
      const { host, status, contentType, send } = createHost('/api/v1/ratings/not-mine');

      filter.catch(new RatingNotFoundError(), host);

      expect(status).toHaveBeenCalledWith(404);
      expect(contentType).toHaveBeenCalledWith('application/problem+json');
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ status: 404, code: 'RATING_NOT_FOUND', instance: '/api/v1/ratings/not-mine' }),
      );
    });
  });

  describe('RatingMediaNotFoundError', () => {
    it('maps to a 404 problem+json body with code RATING_MEDIA_NOT_FOUND', () => {
      const filter = new RatingsErrorFilter();
      const { host, status, send } = createHost();

      filter.catch(new RatingMediaNotFoundError(), host);

      expect(status).toHaveBeenCalledWith(404);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ code: 'RATING_MEDIA_NOT_FOUND' }));
    });
  });

  describe('RatingTargetNotFoundError', () => {
    it('maps to a 404 problem+json body with code RATING_TARGET_NOT_FOUND (distinct from RATING_MEDIA_NOT_FOUND)', () => {
      const filter = new RatingsErrorFilter();
      const { host, status, send } = createHost();

      filter.catch(new RatingTargetNotFoundError(), host);

      expect(status).toHaveBeenCalledWith(404);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ code: 'RATING_TARGET_NOT_FOUND' }));
    });
  });

  describe('RatingProviderUnavailableError', () => {
    it('maps to a 503 problem+json body with code RATING_PROVIDER_UNAVAILABLE, for a retryable failure', () => {
      const filter = new RatingsErrorFilter();
      const { host, status, contentType, send } = createHost();

      filter.catch(new RatingProviderUnavailableError(true), host);

      expect(status).toHaveBeenCalledWith(503);
      expect(contentType).toHaveBeenCalledWith('application/problem+json');
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ status: 503, code: 'RATING_PROVIDER_UNAVAILABLE' }));
    });

    it('maps to 503 for a non-retryable failure too', () => {
      const filter = new RatingsErrorFilter();
      const { host, status } = createHost();

      filter.catch(new RatingProviderUnavailableError(false), host);

      expect(status).toHaveBeenCalledWith(503);
    });
  });

  describe('anti-enumeration: no 403 mapping exists anywhere in this filter', () => {
    it('never produces a 403 for any of the four handled error types', () => {
      const cases = [
        new RatingNotFoundError(),
        new RatingMediaNotFoundError(),
        new RatingTargetNotFoundError(),
        new RatingProviderUnavailableError(true),
      ];

      for (const exception of cases) {
        const filter = new RatingsErrorFilter();
        const { host, status } = createHost();

        filter.catch(exception, host);

        expect(status).not.toHaveBeenCalledWith(403);
      }
    });
  });
});

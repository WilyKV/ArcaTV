import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

import {
  EpisodeNotFoundError,
  TrackedItemNotFoundError,
  TrackingMediaNotFoundError,
  TrackingProviderUnavailableError,
} from '../domain/errors.js';
import { TrackingErrorFilter } from './tracking-error.filter.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * Mirrors apps/api/src/catalog/interface/catalog-error.filter.ts /
 * apps/api/src/account/interface/account-error.filter.ts:
 *
 *   function statusFor(exception): number {
 *     TrackedItemNotFoundError | EpisodeNotFoundError | TrackingMediaNotFoundError -> 404
 *     TrackingProviderUnavailableError -> 503
 *   }
 *
 *   @Catch(TrackedItemNotFoundError, EpisodeNotFoundError, TrackingMediaNotFoundError, TrackingProviderUnavailableError)
 *   export class TrackingErrorFilter implements ExceptionFilter { ... }
 *
 * Registered via `@UseFilters(TrackingErrorFilter)` at the `TrackingController`
 * class level — never global, never via `APP_FILTER` — so other modules'
 * errors keep flowing through the app-wide `ProblemDetailsFilter`.
 *
 * Anti-enumeration (OWASP A01): there is deliberately NO distinct
 * forbidden/403 mapping anywhere in this filter. `TrackedItemNotFoundError`/
 * `EpisodeNotFoundError` are thrown identically whether the resource truly
 * doesn't exist or belongs to a different user (see each use-case's own
 * "ownership" tests) — this filter's job is only to map codes to statuses,
 * it has no way (and must never be given a way) to distinguish the two.
 * ============================================================================
 */

function createHost(url = '/api/v1/tracking/items/some-id'): {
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

describe('TrackingErrorFilter', () => {
  describe('TrackedItemNotFoundError', () => {
    it('maps to a 404 problem+json body with code TRACKED_ITEM_NOT_FOUND', () => {
      const filter = new TrackingErrorFilter();
      const { host, status, contentType, send } = createHost('/api/v1/tracking/items/not-mine');

      filter.catch(new TrackedItemNotFoundError(), host);

      expect(status).toHaveBeenCalledWith(404);
      expect(contentType).toHaveBeenCalledWith('application/problem+json');
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 404,
          code: 'TRACKED_ITEM_NOT_FOUND',
          instance: '/api/v1/tracking/items/not-mine',
        }),
      );
    });
  });

  describe('EpisodeNotFoundError', () => {
    it('maps to a 404 problem+json body with code EPISODE_NOT_FOUND', () => {
      const filter = new TrackingErrorFilter();
      const { host, status, send } = createHost();

      filter.catch(new EpisodeNotFoundError(), host);

      expect(status).toHaveBeenCalledWith(404);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ code: 'EPISODE_NOT_FOUND' }));
    });
  });

  describe('TrackingMediaNotFoundError', () => {
    it('maps to a 404 problem+json body with code MEDIA_NOT_FOUND', () => {
      const filter = new TrackingErrorFilter();
      const { host, status, send } = createHost();

      filter.catch(new TrackingMediaNotFoundError(), host);

      expect(status).toHaveBeenCalledWith(404);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ code: 'MEDIA_NOT_FOUND' }));
    });
  });

  describe('TrackingProviderUnavailableError', () => {
    it('maps to a 503 problem+json body with code TMDB_UNAVAILABLE, for a retryable failure', () => {
      const filter = new TrackingErrorFilter();
      const { host, status, contentType, send } = createHost();

      filter.catch(new TrackingProviderUnavailableError(true), host);

      expect(status).toHaveBeenCalledWith(503);
      expect(contentType).toHaveBeenCalledWith('application/problem+json');
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ status: 503, code: 'TMDB_UNAVAILABLE' }));
    });

    it('maps to 503 for a non-retryable failure too', () => {
      const filter = new TrackingErrorFilter();
      const { host, status } = createHost();

      filter.catch(new TrackingProviderUnavailableError(false), host);

      expect(status).toHaveBeenCalledWith(503);
    });
  });

  describe('anti-enumeration: no 403 mapping exists anywhere in this filter', () => {
    it('never produces a 403 for any of the four handled error types', () => {
      const cases = [
        new TrackedItemNotFoundError(),
        new EpisodeNotFoundError(),
        new TrackingMediaNotFoundError(),
        new TrackingProviderUnavailableError(true),
      ];

      for (const exception of cases) {
        const filter = new TrackingErrorFilter();
        const { host, status } = createHost();

        filter.catch(exception, host);

        expect(status).not.toHaveBeenCalledWith(403);
      }
    });
  });
});

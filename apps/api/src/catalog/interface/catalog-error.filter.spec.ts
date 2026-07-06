import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

import { AmbiguousMatchError, MediaNotFoundError, TmdbUnavailableError } from '../domain/errors.js';
import { CatalogErrorFilter } from './catalog-error.filter.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER
 * ============================================================================
 * `catalog-error.filter.ts` already exists (it was written ahead of any
 * controller ever calling it — see its own doc comment) and most of the
 * assertions below already pass against it as-is. ONE deliberate change is
 * required, and it is what makes this file RED:
 *
 *   `statusFor()` currently maps `TmdbUnavailableError` -> 502 (Bad Gateway).
 *   Update it to map to **503** (`HttpStatus.SERVICE_UNAVAILABLE`) instead.
 *
 * Rationale (per the task brief's endpoint spec for GET /catalog/search,
 * /catalog/shows/:tmdbId, /catalog/movies/:tmdbId): from the point of view of
 * a client of *this* API, an unreachable TMDB is "the resource you asked for
 * is temporarily unavailable" (503) — not "this API is a broken gateway to
 * itself" (502, which implies a fault in bingelog's own reverse-proxy/upstream
 * wiring rather than a third-party provider outage). 404 (MediaNotFoundError)
 * and 409 (AmbiguousMatchError) mappings are unchanged.
 *
 * Once a real CatalogController exists, wire this filter the same way
 * AccountController wires AccountErrorFilter: `@UseFilters(CatalogErrorFilter)`
 * at the controller class level (see account.controller.ts) — not global,
 * and not via `APP_FILTER`, so other modules' errors keep flowing through the
 * app-wide ProblemDetailsFilter.
 *
 * Mocking pattern mirrors
 * apps/api/src/common/filters/problem-details.filter.spec.ts: a hand-built
 * `ArgumentsHost` (no real HTTP server), with chained `jest.fn()`s for
 * `status().contentType().send()`.
 */

function createHost(url = '/api/v1/catalog/whatever'): {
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

describe('CatalogErrorFilter', () => {
  describe('MediaNotFoundError', () => {
    it('maps to a 404 problem+json body with code MEDIA_NOT_FOUND', () => {
      const filter = new CatalogErrorFilter();
      const { host, status, contentType, send } = createHost('/api/v1/catalog/shows/999999999');

      filter.catch(new MediaNotFoundError(), host);

      expect(status).toHaveBeenCalledWith(404);
      expect(contentType).toHaveBeenCalledWith('application/problem+json');
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 404,
          code: 'MEDIA_NOT_FOUND',
          instance: '/api/v1/catalog/shows/999999999',
        }),
      );
    });
  });

  describe('AmbiguousMatchError', () => {
    it('maps to a 409 problem+json body with code AMBIGUOUS_MATCH', () => {
      const filter = new CatalogErrorFilter();
      const { host, status, send } = createHost();

      filter.catch(
        new AmbiguousMatchError([
          {
            tmdbId: 1,
            title: 'A Star Is Born',
            originalTitle: null,
            year: 1976,
            mediaType: 'MOVIE',
            score: 0.5,
          },
        ]),
        host,
      );

      expect(status).toHaveBeenCalledWith(409);
      const body = send.mock.calls[0]?.[0];
      expect(body).toMatchObject({ status: 409, code: 'AMBIGUOUS_MATCH' });
    });
  });

  describe('TmdbUnavailableError', () => {
    it('maps to a 503 (Service Unavailable) problem+json body with code TMDB_UNAVAILABLE, for a retryable failure', () => {
      const filter = new CatalogErrorFilter();
      const { host, status, contentType, send } = createHost();

      filter.catch(new TmdbUnavailableError(true), host);

      expect(status).toHaveBeenCalledWith(503);
      expect(contentType).toHaveBeenCalledWith('application/problem+json');
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ status: 503, code: 'TMDB_UNAVAILABLE' }));
    });

    it('maps to 503 for a non-retryable failure too (retryable only distinguishes retry policy for internal callers, not the HTTP status)', () => {
      const filter = new CatalogErrorFilter();
      const { host, status } = createHost();

      filter.catch(new TmdbUnavailableError(false), host);

      expect(status).toHaveBeenCalledWith(503);
    });
  });

  describe('security: no internal leakage', () => {
    it('never includes the literal string "api_key" or a raw stack trace in the problem+json body', () => {
      const filter = new CatalogErrorFilter();
      const { host, send } = createHost();

      filter.catch(new TmdbUnavailableError(true), host);

      const body = send.mock.calls[0]?.[0];
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain('api_key');
      expect(serialized).not.toContain('at TmdbHttpClient');
    });
  });
});

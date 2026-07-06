import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@bingelog/shared';
import type { Request, Response } from 'express';

import {
  EpisodeNotFoundError,
  TrackedItemInvariantViolationError,
  TrackedItemNotFoundError,
  TrackingMediaNotFoundError,
  TrackingProviderUnavailableError,
} from '../domain/errors.js';

type TrackingDomainError =
  | TrackedItemNotFoundError
  | EpisodeNotFoundError
  | TrackingMediaNotFoundError
  | TrackingProviderUnavailableError
  | TrackedItemInvariantViolationError;

function statusFor(exception: TrackingDomainError): number {
  if (exception instanceof TrackingProviderUnavailableError) {
    return 503;
  }
  if (exception instanceof TrackedItemInvariantViolationError) {
    return 500;
  }
  return 404;
}

/**
 * Maps `tracking` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, mirroring catalog-error.filter.ts /
 * account-error.filter.ts. Registered via `@UseFilters(TrackingErrorFilter)`
 * at the `TrackingController` class level — never global, never via
 * `APP_FILTER` — so other modules' errors keep flowing through the app-wide
 * `ProblemDetailsFilter`.
 *
 * Anti-enumeration (OWASP A01): there is deliberately NO distinct
 * forbidden/403 mapping anywhere in this filter. `TrackedItemNotFoundError`/
 * `EpisodeNotFoundError` are thrown identically whether the resource truly
 * doesn't exist or belongs to a different user (see each use-case's own
 * "ownership" tests) — this filter's job is only to map codes to statuses.
 *
 * review point 4 (invariant guard): `TrackedItemInvariantViolationError`
 * maps to 500, not 404 — it signals corrupted data (a TrackedItem row
 * violating the show/movie exclusivity a DB CHECK constraint is meant to
 * make unreachable), not a legitimate "not found" outcome.
 */
@Catch(
  TrackedItemNotFoundError,
  EpisodeNotFoundError,
  TrackingMediaNotFoundError,
  TrackingProviderUnavailableError,
  TrackedItemInvariantViolationError,
)
export class TrackingErrorFilter implements ExceptionFilter {
  catch(exception: TrackingDomainError, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const status = statusFor(exception);

    const problem = createProblemDetails({
      title: exception.name,
      status,
      detail: exception.message,
      instance: request.url,
      code: exception.code,
    });

    response.status(status).contentType('application/problem+json').send(problem);
  }
}

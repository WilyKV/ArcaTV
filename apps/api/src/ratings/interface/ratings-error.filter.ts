import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@bingelog/shared';
import type { Request, Response } from 'express';

import {
  RatingMediaNotFoundError,
  RatingNotFoundError,
  RatingProviderUnavailableError,
  RatingTargetNotFoundError,
} from '../domain/errors.js';

type RatingsDomainError =
  | RatingNotFoundError
  | RatingMediaNotFoundError
  | RatingTargetNotFoundError
  | RatingProviderUnavailableError;

function statusFor(exception: RatingsDomainError): number {
  if (exception instanceof RatingProviderUnavailableError) {
    return 503;
  }
  return 404;
}

/**
 * Maps `ratings` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, mirroring tracking-error.filter.ts /
 * favorites-error.filter.ts. Registered via `@UseFilters(RatingsErrorFilter)`
 * at the `RatingsController` class level — never global, never via
 * `APP_FILTER` — so other modules' errors keep flowing through the app-wide
 * `ProblemDetailsFilter`.
 *
 * Anti-enumeration (OWASP A01): there is deliberately NO distinct
 * forbidden/403 mapping anywhere in this filter. `RatingNotFoundError` is
 * thrown identically whether the resource truly doesn't exist or belongs to
 * a different user — this filter's job is only to map codes to statuses.
 */
@Catch(RatingNotFoundError, RatingMediaNotFoundError, RatingTargetNotFoundError, RatingProviderUnavailableError)
export class RatingsErrorFilter implements ExceptionFilter {
  catch(exception: RatingsDomainError, host: ArgumentsHost): void {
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

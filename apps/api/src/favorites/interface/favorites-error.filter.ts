import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@bingelog/shared';
import type { Request, Response } from 'express';

import {
  FavoriteInvariantViolationError,
  FavoriteMediaNotFoundError,
  FavoriteNotFoundError,
  FavoriteProviderUnavailableError,
} from '../domain/errors.js';

type FavoritesDomainError =
  | FavoriteNotFoundError
  | FavoriteMediaNotFoundError
  | FavoriteProviderUnavailableError
  | FavoriteInvariantViolationError;

function statusFor(exception: FavoritesDomainError): number {
  if (exception instanceof FavoriteProviderUnavailableError) {
    return 503;
  }
  if (exception instanceof FavoriteInvariantViolationError) {
    return 500;
  }
  return 404;
}

/**
 * Maps `favorites` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, mirroring tracking-error.filter.ts. Registered via
 * `@UseFilters(FavoritesErrorFilter)` at the `FavoritesController` class
 * level — never global.
 *
 * Anti-enumeration (OWASP A01): there is deliberately NO distinct
 * forbidden/403 mapping anywhere in this filter — `FavoriteNotFoundError` is
 * thrown identically whether the resource truly doesn't exist or belongs to
 * a different user.
 *
 * review point 4 (invariant guard): `FavoriteInvariantViolationError` maps
 * to 500, not 404 — it signals corrupted/invariant-violating input (a
 * `CreateFavoriteInput` with neither showId nor movieId, which the DB CHECK
 * constraint is meant to make unreachable), not a legitimate "not found".
 */
@Catch(
  FavoriteNotFoundError,
  FavoriteMediaNotFoundError,
  FavoriteProviderUnavailableError,
  FavoriteInvariantViolationError,
)
export class FavoritesErrorFilter implements ExceptionFilter {
  catch(exception: FavoritesDomainError, host: ArgumentsHost): void {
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

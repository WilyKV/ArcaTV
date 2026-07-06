import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@bingelog/shared';
import type { Request, Response } from 'express';

import { AmbiguousMatchError, MediaNotFoundError, TmdbUnavailableError } from '../domain/errors.js';

type CatalogDomainError = MediaNotFoundError | TmdbUnavailableError | AmbiguousMatchError;

function statusFor(exception: CatalogDomainError): number {
  if (exception instanceof MediaNotFoundError) {
    return 404;
  }
  if (exception instanceof AmbiguousMatchError) {
    return 409;
  }
  // TmdbUnavailableError: unreachable from a client of *this* API is "the
  // resource you asked for is temporarily unavailable" (503), not "this API
  // is a broken gateway to itself" (502).
  return 503;
}

/**
 * Maps `catalog` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, mirroring account-error.filter.ts.
 *
 * Registered via `@UseFilters(CatalogErrorFilter)` at the class level on
 * `CatalogController` (see catalog.controller.ts) — not global, and not via
 * `APP_FILTER` — so other modules' errors keep flowing through the app-wide
 * `ProblemDetailsFilter`. `SearchCatalogUseCase`/`GetMovieDetailsUseCase`
 * throw these directly (HTTP-facing callers); `GetOrSyncShowUseCase`'s
 * result-as-value is translated into a thrown error by the controller. The
 * other resolution use-cases (`ResolveMediaByExternalIdUseCase` /
 * `ResolveMediaByTitleUseCase`) stay purely internal (future M1 import
 * pipeline) and keep reporting failure as a `MatchResult` value — they never
 * throw across this filter.
 */
@Catch(MediaNotFoundError, TmdbUnavailableError, AmbiguousMatchError)
export class CatalogErrorFilter implements ExceptionFilter {
  catch(exception: CatalogDomainError, host: ArgumentsHost): void {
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

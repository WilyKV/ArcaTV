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
  // TmdbUnavailableError
  return 502;
}

/**
 * Maps `catalog` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, mirroring account-error.filter.ts. Not wired to
 * any controller yet in this batch (the resolution use-cases are consumed
 * internally by the future M1 import pipeline, not exposed over HTTP), but
 * kept ready for whichever controller first needs it.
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

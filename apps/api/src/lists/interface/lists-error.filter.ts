import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@bingelog/shared';
import type { Request, Response } from 'express';

import {
  DuplicateListNameError,
  ListItemNotFoundError,
  ListMediaNotFoundError,
  ListNotFoundError,
  ListProviderUnavailableError,
  ListReorderInvalidError,
} from '../domain/errors.js';

type ListsDomainError =
  | ListNotFoundError
  | ListItemNotFoundError
  | DuplicateListNameError
  | ListMediaNotFoundError
  | ListProviderUnavailableError
  | ListReorderInvalidError;

function statusFor(exception: ListsDomainError): number {
  if (exception instanceof ListProviderUnavailableError) {
    return 503;
  }
  if (exception instanceof DuplicateListNameError) {
    return 409;
  }
  if (exception instanceof ListReorderInvalidError) {
    return 400;
  }
  return 404;
}

/**
 * Maps `lists` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, mirroring tracking-error.filter.ts /
 * favorites-error.filter.ts. Registered via `@UseFilters(ListsErrorFilter)`
 * at the `ListsController` class level — never global.
 *
 * Anti-enumeration (OWASP A01): there is deliberately NO distinct
 * forbidden/403 mapping anywhere in this filter — `ListNotFoundError`/
 * `ListItemNotFoundError` (INCLUDING the "crossed" case) are thrown
 * identically whether the resource truly doesn't exist or belongs to a
 * different owner.
 */
@Catch(
  ListNotFoundError,
  ListItemNotFoundError,
  DuplicateListNameError,
  ListMediaNotFoundError,
  ListProviderUnavailableError,
  ListReorderInvalidError,
)
export class ListsErrorFilter implements ExceptionFilter {
  catch(exception: ListsDomainError, host: ArgumentsHost): void {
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

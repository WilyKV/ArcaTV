import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@arcatv/shared';
import type { Request, Response } from 'express';

import { CannotFollowSelfError, ProfileUserNotFoundError } from '../domain/errors.js';

type ProfileDomainError = ProfileUserNotFoundError | CannotFollowSelfError;

function statusFor(exception: ProfileDomainError): number {
  // Trying to follow yourself is a well-formed but unprocessable request.
  return exception instanceof CannotFollowSelfError ? 422 : 404;
}

/**
 * Maps `profile` domain errors to RFC 7807 (application/problem+json)
 * responses, mirroring TrackingErrorFilter. Registered per-controller via
 * `@UseFilters(ProfileErrorFilter)` — never global — so other modules keep
 * flowing through the app-wide `ProblemDetailsFilter`.
 *
 * Anti-enumeration (OWASP A01): `ProfileUserNotFoundError` is a plain 404 with
 * no distinct 403 anywhere, identical whether the target truly doesn't exist
 * or is soft-deleted.
 */
@Catch(ProfileUserNotFoundError, CannotFollowSelfError)
export class ProfileErrorFilter implements ExceptionFilter {
  catch(exception: ProfileDomainError, host: ArgumentsHost): void {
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

import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@arcatv/shared';
import type { Request, Response } from 'express';

import { CommentNotFoundError } from '../domain/errors.js';

/**
 * Maps `comments` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, mirroring ratings-error.filter.ts. Registered via
 * `@UseFilters(CommentsErrorFilter)` at the controller class level — never
 * global — so other modules' errors keep flowing through the app-wide
 * `ProblemDetailsFilter`.
 *
 * Anti-enumeration (OWASP A01): `CommentNotFoundError` always maps to 404,
 * never 403 — thrown identically whether the comment doesn't exist or belongs
 * to another user. (The cloud-entitlement 403 comes from `CloudGuard`, an
 * access-tier gate — not a per-resource IDOR surface — and flows through the
 * global filter, not this one.)
 */
@Catch(CommentNotFoundError)
export class CommentsErrorFilter implements ExceptionFilter {
  catch(exception: CommentNotFoundError, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const problem = createProblemDetails({
      title: exception.name,
      status: 404,
      detail: exception.message,
      instance: request.url,
      code: exception.code,
    });

    response.status(404).contentType('application/problem+json').send(problem);
  }
}

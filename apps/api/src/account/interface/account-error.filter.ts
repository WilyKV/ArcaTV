import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@bingelog/shared';
import type { Request, Response } from 'express';

import {
  AccountLockedError,
  EmailAlreadyExistsError,
  InvalidCredentialsError,
  RefreshTokenInvalidError,
  RefreshTokenReusedError,
} from '../domain/errors.js';

type AccountDomainError =
  | EmailAlreadyExistsError
  | InvalidCredentialsError
  | AccountLockedError
  | RefreshTokenInvalidError
  | RefreshTokenReusedError;

function statusFor(exception: AccountDomainError): number {
  if (exception instanceof EmailAlreadyExistsError) {
    return 409;
  }
  if (exception instanceof AccountLockedError) {
    return 423;
  }
  // InvalidCredentialsError, RefreshTokenInvalidError, RefreshTokenReusedError
  return 401;
}

/**
 * Maps `account` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, including the machine-readable `code` clients
 * branch on (InitialPrompt.md §9/§10). Scoped to AccountController so other
 * modules' errors keep flowing through the app-wide ProblemDetailsFilter.
 */
@Catch(
  EmailAlreadyExistsError,
  InvalidCredentialsError,
  AccountLockedError,
  RefreshTokenInvalidError,
  RefreshTokenReusedError,
)
export class AccountErrorFilter implements ExceptionFilter {
  catch(exception: AccountDomainError, host: ArgumentsHost): void {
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

import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch, Logger } from '@nestjs/common';
import { createProblemDetails } from '@arcatv/shared';
import type { Request, Response } from 'express';

import {
  AccountLockedError,
  EmailAlreadyExistsError,
  EmailNotAllowedError,
  InvalidCredentialsError,
  InvalidTwoFactorCodeError,
  RefreshTokenInvalidError,
  RefreshTokenReusedError,
  TwoFactorRequiredError,
  UserNotFoundError,
} from '../domain/errors.js';

type AccountDomainError =
  | EmailAlreadyExistsError
  | EmailNotAllowedError
  | InvalidCredentialsError
  | AccountLockedError
  | RefreshTokenInvalidError
  | RefreshTokenReusedError
  | UserNotFoundError
  | TwoFactorRequiredError
  | InvalidTwoFactorCodeError;

function statusFor(exception: AccountDomainError): number {
  if (exception instanceof EmailAlreadyExistsError) {
    return 409;
  }
  if (exception instanceof EmailNotAllowedError) {
    // Deliberate policy decision (not anti-enumeration, unlike login's
    // InvalidCredentialsError): registration reports the closed-beta
    // rejection outright so the front-end can show a dedicated message.
    return 403;
  }
  if (exception instanceof AccountLockedError) {
    return 423;
  }
  // InvalidCredentialsError, RefreshTokenInvalidError, RefreshTokenReusedError,
  // UserNotFoundError: a valid token referencing a since-deleted account is
  // treated as "not authenticated", not "not found" (anti-enumeration,
  // InitialPrompt.md §10 — reveals nothing beyond any other auth failure).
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
  EmailNotAllowedError,
  InvalidCredentialsError,
  AccountLockedError,
  RefreshTokenInvalidError,
  RefreshTokenReusedError,
  UserNotFoundError,
  TwoFactorRequiredError,
  InvalidTwoFactorCodeError,
)
export class AccountErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(AccountErrorFilter.name);

  catch(exception: AccountDomainError, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const status = statusFor(exception);

    if (exception instanceof RefreshTokenReusedError) {
      // Security-correlation log (InitialPrompt.md §10): a reused refresh
      // token is a theft/replay signal. `familyId` is never returned to the
      // client (the response body only carries `code`/`detail`) but is
      // logged server-side so an operator can correlate this event with the
      // `revokeFamily` write and the rest of that family's request history.
      this.logger.warn(
        `Refresh token reuse detected; revoked token family ${exception.familyId}`,
      );
    }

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

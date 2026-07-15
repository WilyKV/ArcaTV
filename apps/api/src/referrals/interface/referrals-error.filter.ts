import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@arcatv/shared';
import type { Request, Response } from 'express';

import { ReferralAlreadySetError, ReferralCodeNotFoundError, ReferralSelfError } from '../domain/errors.js';

type ReferralDomainError = ReferralCodeNotFoundError | ReferralAlreadySetError | ReferralSelfError;

function statusFor(exception: ReferralDomainError): number {
  if (exception instanceof ReferralCodeNotFoundError) return 404;
  if (exception instanceof ReferralAlreadySetError) return 409;
  return 400; // ReferralSelfError
}

/**
 * Maps `referrals` domain errors to RFC 7807 responses. Registered per-module
 * via `@UseFilters`. Referral codes are shareable (not per-user resources), so
 * there is no anti-enumeration 404-uniformity concern here: distinct
 * 404/409/400 statuses are appropriate.
 */
@Catch(ReferralCodeNotFoundError, ReferralAlreadySetError, ReferralSelfError)
export class ReferralsErrorFilter implements ExceptionFilter {
  catch(exception: ReferralDomainError, host: ArgumentsHost): void {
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

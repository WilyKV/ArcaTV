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
 * problem+json) responses, mirroring account-error.filter.ts.
 *
 * Deliberately NOT registered anywhere yet (no `@UseFilters`, no `APP_FILTER`
 * provider in CatalogModule) — and that is a decision, not an oversight.
 * `CatalogModule` exposes no controller today: `ResolveMediaByExternalIdUseCase`
 * / `ResolveMediaByTitleUseCase` / `GetOrSyncShowUseCase` are consumed
 * internally (by the future M1 import pipeline) and report failure as a
 * `MatchResult` *value* (`status: 'not_found' | 'ambiguous' | 'provider_error'`),
 * never by throwing one of `MediaNotFoundError`/`AmbiguousMatchError`/
 * `TmdbUnavailableError` back at a caller — see resolve-media-by-*.use-case.ts.
 * With nothing left in this module that can throw these across an HTTP
 * boundary, registering this filter now (globally or module-scoped) would add
 * a provider with no exception to ever catch: inert, untestable, and pure
 * surface area. It is kept, fully written and ready, for whichever future
 * controller first calls one of these use-cases (or otherwise lets one of
 * these errors propagate) and needs its failures normalized to
 * `application/problem+json` — wire it there, not here.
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

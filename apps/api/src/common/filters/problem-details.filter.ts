import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { createProblemDetails, type ProblemDetails } from '@bingelog/shared';
import type { Request, Response } from 'express';

/**
 * Global exception filter: turns every thrown error — HttpException or not —
 * into a normalized RFC 7807 (application/problem+json) response. This is the
 * single place that decides the wire shape of API errors (see §9/§10 of
 * InitialPrompt.md), so no controller needs to hand-roll error bodies.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const problem = this.toProblemDetails(exception, request.url);

    // Comparing a plain numeric HTTP status against HttpStatus's numeric enum is intentional.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
    if (problem.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        { url: request.url, method: request.method, status: problem.status },
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(problem.status).contentType('application/problem+json').send(problem);
  }

  private toProblemDetails(exception: unknown, instance: string): ProblemDetails {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();

      if (typeof body === 'object' && body !== null) {
        const record = body as Record<string, unknown>;
        const message = record['message'];
        const detail = Array.isArray(message)
          ? message.join(', ')
          : (message as string | undefined);

        return createProblemDetails({
          title: (record['error'] as string | undefined) ?? exception.name,
          status,
          instance,
          ...(detail !== undefined ? { detail } : {}),
        });
      }

      return createProblemDetails({
        title: exception.name,
        status,
        detail: String(body),
        instance,
      });
    }

    return createProblemDetails({
      title: 'Internal Server Error',
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      detail: 'An unexpected error occurred.',
      instance,
      code: 'INTERNAL_SERVER_ERROR',
    });
  }
}

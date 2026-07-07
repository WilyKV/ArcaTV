import type { ProblemDetails } from '@bingelog/shared';

/**
 * Error thrown by the API client for every non-2xx response. Wraps the raw
 * RFC 7807 problem+json body (or a synthetic equivalent when the server
 * didn't return a valid one) so callers can branch on `status`/`code` or
 * display `message` directly.
 */
export class ApiError extends Error {
  readonly problem: ProblemDetails;
  readonly status: number;

  constructor(problem: ProblemDetails) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
    this.problem = problem;
    this.status = problem.status;
  }

  get code(): string | undefined {
    return this.problem.code;
  }
}

import type { ProblemDetails } from '@bingelog/shared';
import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/lib/api/errors.js';

describe('ApiError', () => {
  it('should be an instance of Error', () => {
    const problem: ProblemDetails = { type: 'about:blank', title: 'Server Error', status: 500 };

    const error = new ApiError(problem);

    expect(error).toBeInstanceOf(Error);
  });

  it('should have the name ApiError', () => {
    const problem: ProblemDetails = { type: 'about:blank', title: 'Server Error', status: 500 };

    const error = new ApiError(problem);

    expect(error.name).toBe('ApiError');
  });

  it('should expose the http status from the problem details', () => {
    const problem: ProblemDetails = { type: 'about:blank', title: 'Not Found', status: 404 };

    const error = new ApiError(problem);

    expect(error.status).toBe(404);
  });

  it('should expose the raw problem details object', () => {
    const problem: ProblemDetails = {
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'x is invalid',
    };

    const error = new ApiError(problem);

    expect(error.problem).toEqual(problem);
  });

  it('should use the problem detail as the error message when detail is present', () => {
    const problem: ProblemDetails = {
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'Field x is invalid',
    };

    const error = new ApiError(problem);

    expect(error.message).toBe('Field x is invalid');
  });

  it('should fall back to the problem title as the error message when detail is absent', () => {
    const problem: ProblemDetails = { type: 'about:blank', title: 'Unauthorized', status: 401 };

    const error = new ApiError(problem);

    expect(error.message).toBe('Unauthorized');
  });

  it('should expose the problem code when present', () => {
    const problem: ProblemDetails = {
      type: 'about:blank',
      title: 'Invalid credentials',
      status: 401,
      code: 'INVALID_CREDENTIALS',
    };

    const error = new ApiError(problem);

    expect(error.code).toBe('INVALID_CREDENTIALS');
  });

  it('should return undefined for the code when the problem details has no code', () => {
    const problem: ProblemDetails = { type: 'about:blank', title: 'Server Error', status: 500 };

    const error = new ApiError(problem);

    expect(error.code).toBeUndefined();
  });
});

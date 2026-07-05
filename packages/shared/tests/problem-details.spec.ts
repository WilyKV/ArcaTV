import { describe, expect, it } from 'vitest';

import { createProblemDetails, problemDetailsSchema } from '../src/errors/problem-details.js';

describe('problemDetailsSchema', () => {
  it('accepts a well-formed RFC 7807 payload', () => {
    const result = problemDetailsSchema.safeParse({
      type: 'https://bingelog.app/problems/validation-error',
      title: 'Validation failed',
      status: 422,
      detail: 'Field "email" must be a valid email address.',
      instance: '/api/v1/users',
      code: 'VALIDATION_ERROR',
      timestamp: '2026-07-05T12:00:00.000Z',
      errors: [{ field: 'email', message: 'must be a valid email address' }],
    });

    expect(result.success).toBe(true);
  });

  it('applies the "about:blank" default type when omitted', () => {
    const result = problemDetailsSchema.parse({
      title: 'Internal Server Error',
      status: 500,
    });

    expect(result.type).toBe('about:blank');
  });

  it.each([
    { title: '', status: 500 }, // empty title
    { title: 'Bad', status: 99 }, // status below 100
    { title: 'Bad', status: 600 }, // status above 599
    { status: 400 }, // missing required title
  ])('rejects an invalid payload %#', (payload) => {
    const result = problemDetailsSchema.safeParse(payload);

    expect(result.success).toBe(false);
  });
});

describe('createProblemDetails', () => {
  it('produces a schema-valid object with a generated UTC timestamp', () => {
    const problem = createProblemDetails({
      title: 'Not Found',
      status: 404,
      detail: 'Show 42 does not exist.',
      code: 'SHOW_NOT_FOUND',
    });

    expect(problemDetailsSchema.safeParse(problem).success).toBe(true);
    expect(problem.type).toBe('about:blank');
    expect(() => new Date(problem.timestamp as string).toISOString()).not.toThrow();
  });
});

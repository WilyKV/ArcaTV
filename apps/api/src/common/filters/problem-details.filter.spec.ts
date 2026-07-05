import { type ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

import { ProblemDetailsFilter } from './problem-details.filter.js';

function createHost(url = '/api/v1/whatever'): {
  host: ArgumentsHost;
  status: jest.Mock;
  contentType: jest.Mock;
  send: jest.Mock;
} {
  const send = jest.fn();
  const contentType = jest.fn().mockReturnValue({ send });
  const status = jest.fn().mockReturnValue({ contentType });

  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url, method: 'GET' }),
    }),
  } as unknown as ArgumentsHost;

  return { host, status, contentType, send };
}

describe('ProblemDetailsFilter', () => {
  it('maps an HttpException to a matching RFC 7807 problem+json body', () => {
    const filter = new ProblemDetailsFilter();
    const { host, status, contentType, send } = createHost('/api/v1/shows/999');

    filter.catch(new HttpException('Show not found', HttpStatus.NOT_FOUND), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(contentType).toHaveBeenCalledWith('application/problem+json');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 404,
        detail: 'Show not found',
        instance: '/api/v1/shows/999',
      }),
    );
  });

  it('maps an unknown thrown value to a 500 problem+json body without leaking internals', () => {
    const filter = new ProblemDetailsFilter();
    const { host, status, send } = createHost();

    filter.catch(new Error('some internal secret detail'), host);

    expect(status).toHaveBeenCalledWith(500);
    const body = send.mock.calls[0]?.[0];
    expect(body).toMatchObject({ status: 500, code: 'INTERNAL_SERVER_ERROR' });
    expect(JSON.stringify(body)).not.toContain('some internal secret detail');
  });
});

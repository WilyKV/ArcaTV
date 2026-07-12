import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

import {
  EmailAlreadyExistsError,
  EmailNotAllowedError,
  InvalidCredentialsError,
} from '../domain/errors.js';
import { AccountErrorFilter } from './account-error.filter.js';

/**
 * RED phase (bêta fermée allowlist, CLAUDE.md "Priorités" §2 Sécurité):
 * `EmailNotAllowedError` does not exist yet in ../domain/errors.ts, so the
 * import above fails to resolve and every test in this file currently
 * fails — the expected Red signal. Once it exists, `AccountErrorFilter`
 * must additionally `@Catch()` it and map it to 403 Forbidden with the
 * stable `EMAIL_NOT_ALLOWED` code (never a generic 401/500, so a
 * front-end can show a dedicated "you're not on the beta list" message —
 * this is a deliberate policy decision, not an anti-enumeration case,
 * unlike login's `InvalidCredentialsError`).
 *
 * No spec file previously existed for AccountErrorFilter; this file is
 * intentionally narrow (the new mapping plus a couple of pre-existing
 * mappings as regression guards, since Green-phase work here means editing
 * both `statusFor()` and the `@Catch(...)` list) rather than re-testing
 * every branch of `statusFor()` that already exists.
 *
 * Mocking pattern matches the sibling `ProblemDetailsFilter` spec
 * (apps/api/src/common/filters/problem-details.filter.spec.ts): a plain
 * object cast to `ArgumentsHost`, with `switchToHttp()` returning stub
 * `getResponse`/`getRequest`, and a chained-mock Response
 * (`status(...).contentType(...).send(...)`).
 */
function createHost(url = '/auth/register'): {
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
      getRequest: () => ({ url, method: 'POST' }),
    }),
  } as unknown as ArgumentsHost;

  return { host, status, contentType, send };
}

describe('AccountErrorFilter', () => {
  describe('EmailNotAllowedError (bêta fermée allowlist)', () => {
    it('maps EmailNotAllowedError to a 403 Forbidden problem+json response with the EMAIL_NOT_ALLOWED code', () => {
      const filter = new AccountErrorFilter();
      const { host, status, contentType, send } = createHost('/auth/register');

      filter.catch(new EmailNotAllowedError(), host);

      expect(status).toHaveBeenCalledWith(403);
      expect(contentType).toHaveBeenCalledWith('application/problem+json');
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 403,
          code: 'EMAIL_NOT_ALLOWED',
        }),
      );
    });

    it('sets the request URL as the problem+json instance for EmailNotAllowedError', () => {
      const filter = new AccountErrorFilter();
      const { host, send } = createHost('/auth/login');

      filter.catch(new EmailNotAllowedError(), host);

      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ instance: '/auth/login' }),
      );
    });
  });

  describe('regression: pre-existing mappings unaffected by the new branch', () => {
    it('still maps EmailAlreadyExistsError to 409 Conflict', () => {
      const filter = new AccountErrorFilter();
      const { host, status } = createHost();

      filter.catch(new EmailAlreadyExistsError(), host);

      expect(status).toHaveBeenCalledWith(409);
    });

    it('still maps InvalidCredentialsError to 401 Unauthorized', () => {
      const filter = new AccountErrorFilter();
      const { host, status } = createHost();

      filter.catch(new InvalidCredentialsError(), host);

      expect(status).toHaveBeenCalledWith(401);
    });
  });
});

import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

import {
  ImportArchiveTooLargeError,
  ImportArchiveUnreadableError,
  ImportJobNotFoundError,
  ImportJobProcessingError,
} from '../domain/errors.js';
import { ImportErrorFilter } from './import-error.filter.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-b2 — RFC 7807 error mapping)
 * ============================================================================
 * Mirrors tracking-error.filter.ts / catalog-error.filter.ts exactly:
 *
 *   // apps/api/src/import/interface/import-error.filter.ts
 *   @Catch(ImportJobNotFoundError)
 *   export class ImportErrorFilter implements ExceptionFilter {
 *     catch(exception: ImportJobNotFoundError, host: ArgumentsHost): void;
 *   }
 *
 * `ImportJobNotFoundError` -> HTTP 404, `application/problem+json`, `code`
 * equal to the error's own `code` property, `title` equal to `exception.name`,
 * `detail` equal to `exception.message`, `instance` equal to the request URL.
 *
 * This filter is registered via `@UseFilters(ImportErrorFilter)` at the
 * `ImportController` class level (never global) — same convention as every
 * sibling module. The upload endpoint's "missing file" (400) / "wrong file
 * type" (415) / "file too large at the HTTP-upload layer" (413, multer's own
 * `LIMIT_FILE_SIZE` -> `PayloadTooLargeException` mapping inside
 * `@nestjs/platform-express`'s `FileInterceptor`) cases are plain built-in
 * Nest `HttpException`s — those already flow correctly through the app-wide,
 * catch-everything `ProblemDetailsFilter`
 * (apps/api/src/common/filters/problem-details.filter.ts, which reads
 * `exception.getStatus()` for any `HttpException`), with no import-specific
 * filter code needed for them at all. See apps/api/test/import-http.e2e-spec.ts
 * for black-box coverage of those three HTTP-level cases.
 *
 * ADDENDUM (T-b2 NO-GO hardening — security + code review follow-up): this
 * filter must ALSO `@Catch` the two new domain errors raised by
 * `ZipArchiveReader` (apps/api/src/import/infrastructure/zip-archive.reader.ts
 * / zip-archive.reader.spec.ts for the Red-phase reader specs) for the
 * decompression-time failure modes multer's upload-size limit cannot catch
 * (a "small on the wire, huge once decompressed" zip bomb; a corrupted or
 * non-ZIP payload that nonetheless passed the `.zip` extension check):
 *
 *   // apps/api/src/import/domain/errors.ts
 *   export class ImportArchiveTooLargeError extends Error {
 *     readonly code = 'IMPORT_ARCHIVE_TOO_LARGE';
 *     constructor(); // no argument, same anti-enumeration shape as
 *                    // ImportJobNotFoundError
 *   }
 *   export class ImportArchiveUnreadableError extends Error {
 *     readonly code = 'IMPORT_ARCHIVE_UNREADABLE';
 *     constructor(); // no argument
 *   }
 *
 *   // apps/api/src/import/interface/import-error.filter.ts
 *   @Catch(ImportJobNotFoundError, ImportArchiveTooLargeError, ImportArchiveUnreadableError)
 *   export class ImportErrorFilter implements ExceptionFilter {
 *     catch(
 *       exception: ImportJobNotFoundError | ImportArchiveTooLargeError | ImportArchiveUnreadableError,
 *       host: ArgumentsHost,
 *     ): void;
 *   }
 *
 * Status mapping (both new errors follow the exact same problem+json body
 * shape as `ImportJobNotFoundError` — `code`/`title`/`detail`/`instance` —
 * only `status` differs per error type):
 *   - `ImportArchiveTooLargeError` -> HTTP 413 (Payload Too Large) — same
 *     status family as multer's own upload-size 413, kept consistent so
 *     every "the archive is too big" failure mode looks the same on the wire
 *     regardless of WHERE it was caught (upload-time vs. decompression-time).
 *   - `ImportArchiveUnreadableError` -> HTTP 422 (Unprocessable Entity) — the
 *     upload itself was syntactically fine (right size, right `.zip` name),
 *     but its CONTENT cannot be processed; 422 is the RFC 7807-friendly,
 *     already-established-elsewhere-in-this-repo status for "well-formed
 *     request, semantically/content-wise invalid body", distinct from a
 *     generic 400.
 * ============================================================================
 */

interface FakeResponse {
  status: jest.Mock<(code: number) => FakeResponse>;
  contentType: jest.Mock<(type: string) => FakeResponse>;
  send: jest.Mock<(body: unknown) => FakeResponse>;
}

function createFakeResponse(): FakeResponse {
  const response: FakeResponse = {
    status: jest.fn((_code: number) => response),
    contentType: jest.fn((_type: string) => response),
    send: jest.fn((_body: unknown) => response),
  };
  return response;
}

function createHost(requestUrl: string, response: FakeResponse): ArgumentsHost {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ url: requestUrl }),
      getResponse: () => response,
      getNext: () => undefined,
    }),
    getArgs: () => [],
    getArgByIndex: () => undefined,
    switchToRpc: () => {
      throw new Error('not used in this test');
    },
    switchToWs: () => {
      throw new Error('not used in this test');
    },
    getType: () => 'http',
  } as unknown as ArgumentsHost;
}

describe('ImportErrorFilter', () => {
  it('maps ImportJobNotFoundError to HTTP 404, application/problem+json', () => {
    const response = createFakeResponse();
    const host = createHost('/api/v1/import/some-job-id', response);
    const filter = new ImportErrorFilter();
    const exception = new ImportJobNotFoundError();

    filter.catch(exception, host);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.contentType).toHaveBeenCalledWith('application/problem+json');
  });

  it('sends a problem+json body carrying the error code, title, detail and instance URL', () => {
    const response = createFakeResponse();
    const host = createHost('/api/v1/import/some-job-id', response);
    const filter = new ImportErrorFilter();
    const exception = new ImportJobNotFoundError();

    filter.catch(exception, host);

    const [sentBody] = response.send.mock.calls[0] ?? [];
    const body = sentBody as {
      status: number;
      title: string;
      detail?: string;
      instance?: string;
      code?: string;
    };

    expect(body.status).toBe(404);
    expect(body.title).toBe(exception.name);
    expect(body.detail).toBe(exception.message);
    expect(body.instance).toBe('/api/v1/import/some-job-id');
    expect(body.code).toBe(exception.code);
  });

  it('never returns a 403 for ImportJobNotFoundError (anti-enumeration — always 404)', () => {
    const response = createFakeResponse();
    const host = createHost('/api/v1/import/other-users-job', response);
    const filter = new ImportErrorFilter();

    filter.catch(new ImportJobNotFoundError(), host);

    expect(response.status).not.toHaveBeenCalledWith(403);
    expect(response.status).toHaveBeenCalledWith(404);
  });

  describe('ImportArchiveTooLargeError (zip-bomb decompression cap exceeded)', () => {
    it('maps to HTTP 413, application/problem+json', () => {
      const response = createFakeResponse();
      const host = createHost('/api/v1/import/some-job-id', response);
      const filter = new ImportErrorFilter();
      const exception = new ImportArchiveTooLargeError();

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(413);
      expect(response.contentType).toHaveBeenCalledWith('application/problem+json');
    });

    it('sends a problem+json body carrying the error code, title, detail and instance URL', () => {
      const response = createFakeResponse();
      const host = createHost('/api/v1/import/some-job-id', response);
      const filter = new ImportErrorFilter();
      const exception = new ImportArchiveTooLargeError();

      filter.catch(exception, host);

      const [sentBody] = response.send.mock.calls[0] ?? [];
      const body = sentBody as {
        status: number;
        title: string;
        detail?: string;
        instance?: string;
        code?: string;
      };

      expect(body.status).toBe(413);
      expect(body.title).toBe(exception.name);
      expect(body.detail).toBe(exception.message);
      expect(body.instance).toBe('/api/v1/import/some-job-id');
      expect(body.code).toBe('IMPORT_ARCHIVE_TOO_LARGE');
      expect(body.code).toBe(exception.code);
    });
  });

  describe('ImportArchiveUnreadableError (corrupted / non-ZIP archive content)', () => {
    it('maps to HTTP 422, application/problem+json', () => {
      const response = createFakeResponse();
      const host = createHost('/api/v1/import/some-job-id', response);
      const filter = new ImportErrorFilter();
      const exception = new ImportArchiveUnreadableError();

      filter.catch(exception, host);

      expect(response.status).toHaveBeenCalledWith(422);
      expect(response.contentType).toHaveBeenCalledWith('application/problem+json');
    });

    it('sends a problem+json body carrying the error code, title, detail and instance URL', () => {
      const response = createFakeResponse();
      const host = createHost('/api/v1/import/some-job-id', response);
      const filter = new ImportErrorFilter();
      const exception = new ImportArchiveUnreadableError();

      filter.catch(exception, host);

      const [sentBody] = response.send.mock.calls[0] ?? [];
      const body = sentBody as {
        status: number;
        title: string;
        detail?: string;
        instance?: string;
        code?: string;
      };

      expect(body.status).toBe(422);
      expect(body.title).toBe(exception.name);
      expect(body.detail).toBe(exception.message);
      expect(body.instance).toBe('/api/v1/import/some-job-id');
      expect(body.code).toBe('IMPORT_ARCHIVE_UNREADABLE');
      expect(body.code).toBe(exception.code);
    });

    it('never returns a 500 for a corrupted archive (it is a client-content problem, not a server fault)', () => {
      const response = createFakeResponse();
      const host = createHost('/api/v1/import/some-job-id', response);
      const filter = new ImportErrorFilter();

      filter.catch(new ImportArchiveUnreadableError(), host);

      expect(response.status).not.toHaveBeenCalledWith(500);
      expect(response.status).toHaveBeenCalledWith(422);
    });
  });

  /**
   * ==========================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — Feature B (T-h2, RETENTER)
   * ==========================================================================
   * `ImportErrorFilter` must ALSO `@Catch(ImportJobProcessingError)` and map
   * it to HTTP 409 (Conflict) — a retry was requested while the job is still
   * PENDING/PROCESSING, i.e. the request conflicts with the job's current
   * state. Same problem+json body shape as the other domain errors
   * (`code`/`title`/`detail`/`instance`), only `status` differs. Extend both
   * the `@Catch(...)` decorator, the union type, and `STATUS_BY_ERROR_CODE`
   * with `IMPORT_JOB_PROCESSING: 409`.
   * ==========================================================================
   */
  describe('ImportJobProcessingError (retry requested while job PENDING/PROCESSING)', () => {
    it('maps to HTTP 409, application/problem+json', () => {
      const response = createFakeResponse();
      const host = createHost('/api/v1/import/some-job-id/retry', response);
      const filter = new ImportErrorFilter();

      filter.catch(new ImportJobProcessingError(), host);

      expect(response.status).toHaveBeenCalledWith(409);
      expect(response.contentType).toHaveBeenCalledWith('application/problem+json');
    });

    it('sends a problem+json body carrying the error code, title, detail and instance URL', () => {
      const response = createFakeResponse();
      const host = createHost('/api/v1/import/some-job-id/retry', response);
      const filter = new ImportErrorFilter();
      const exception = new ImportJobProcessingError();

      filter.catch(exception, host);

      const [sentBody] = response.send.mock.calls[0] ?? [];
      const body = sentBody as {
        status: number;
        title: string;
        detail?: string;
        instance?: string;
        code?: string;
      };

      expect(body.status).toBe(409);
      expect(body.title).toBe(exception.name);
      expect(body.detail).toBe(exception.message);
      expect(body.instance).toBe('/api/v1/import/some-job-id/retry');
      expect(body.code).toBe('IMPORT_JOB_PROCESSING');
      expect(body.code).toBe(exception.code);
    });

    it('never returns a 404 or 500 for a still-processing conflict (it is a 409)', () => {
      const response = createFakeResponse();
      const host = createHost('/api/v1/import/some-job-id/retry', response);
      const filter = new ImportErrorFilter();

      filter.catch(new ImportJobProcessingError(), host);

      expect(response.status).not.toHaveBeenCalledWith(404);
      expect(response.status).not.toHaveBeenCalledWith(500);
      expect(response.status).toHaveBeenCalledWith(409);
    });
  });
});

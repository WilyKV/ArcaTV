import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch } from '@nestjs/common';
import { createProblemDetails } from '@bingelog/shared';
import type { Request, Response } from 'express';

import {
  ImportArchiveTooLargeError,
  ImportArchiveUnreadableError,
  ImportJobNotFoundError,
  ImportJobProcessingError,
} from '../domain/errors.js';

type ImportDomainError =
  | ImportJobNotFoundError
  | ImportArchiveTooLargeError
  | ImportArchiveUnreadableError
  | ImportJobProcessingError;

/** HTTP status per domain error, keyed by the error's own `code`. */
const STATUS_BY_ERROR_CODE: Record<ImportDomainError['code'], number> = {
  IMPORT_JOB_NOT_FOUND: 404,
  IMPORT_ARCHIVE_TOO_LARGE: 413,
  IMPORT_ARCHIVE_UNREADABLE: 422,
  IMPORT_JOB_PROCESSING: 409,
};

/**
 * Maps `import` domain errors to normalized RFC 7807 (application/
 * problem+json) responses, mirroring tracking-error.filter.ts /
 * catalog-error.filter.ts. Registered via `@UseFilters(ImportErrorFilter)`
 * at the `ImportController` class level — never global.
 *
 * `uploadImport`'s own 400 (no file) / 415 (wrong type) / 413 (too large at
 * the HTTP-upload layer) cases are plain built-in Nest `HttpException`s and
 * already flow correctly through the app-wide `ProblemDetailsFilter` — no
 * import-specific filter code needed for them. `ImportArchiveTooLargeError`
 * (decompression-time, zip-bomb cap) and `ImportArchiveUnreadableError`
 * (corrupted/non-ZIP content) are raised by `ZipArchiveReader` and only
 * caught here.
 */
@Catch(ImportJobNotFoundError, ImportArchiveTooLargeError, ImportArchiveUnreadableError, ImportJobProcessingError)
export class ImportErrorFilter implements ExceptionFilter {
  catch(exception: ImportDomainError, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const status = STATUS_BY_ERROR_CODE[exception.code];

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

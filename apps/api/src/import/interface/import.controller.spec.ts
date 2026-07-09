import { BadRequestException, HttpStatus, UnsupportedMediaTypeException } from '@nestjs/common';
import { importJobResponseSchema, type ImportJobResponse } from '@bingelog/shared';
import { describe, expect, it, jest } from '@jest/globals';
import type { Response } from 'express';

import type { ImportJobRecord } from '../application/ports/import-job-repository.port.js';
import type { CreateImportJobUseCase } from '../application/use-cases/create-import-job.use-case.js';
import type { GetImportJobUseCase } from '../application/use-cases/get-import-job.use-case.js';
import type { ListImportJobsUseCase } from '../application/use-cases/list-import-jobs.use-case.js';
import { ImportJobNotFoundError } from '../domain/errors.js';
import { ImportController } from './import.controller.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-b2 — HTTP boundary)
 * ============================================================================
 * Thin controller unit test, mocked use-cases, no Nest bootstrap (there is no
 * prior example of this pattern in the repo — every other controller only
 * has a `.skip-throttle.spec.ts` sibling; see
 * import.controller.skip-throttle.spec.ts for that half). Pins down:
 *
 *   // apps/api/src/import/interface/import.controller.ts
 *   @Controller('import')
 *   @UseFilters(ImportErrorFilter)
 *   export class ImportController {
 *     constructor(
 *       createImportJobUseCase: CreateImportJobUseCase,
 *       getImportJobUseCase: GetImportJobUseCase,
 *       listImportJobsUseCase: ListImportJobsUseCase,
 *     );
 *
 *     // POST / — @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_FILE_SIZE_BYTES, files: 1 } }))
 *     uploadImport(userId: string, file: Express.Multer.File | undefined, response: Response): Promise<ImportJobResponse>;
 *
 *     // GET /:importJobId
 *     getImportJob(userId: string, params: { importJobId: string }): Promise<ImportJobResponse>;
 *
 *     // GET /
 *     listImportJobs(userId: string): Promise<ImportJobResponse[]>;
 *   }
 *
 * `uploadImport` validates the file itself (the interceptor only enforces
 * SIZE — multer's own `LIMIT_FILE_SIZE` -> 413 mapping, see
 * import-error.filter.spec.ts's note):
 *   - no file at all (`file === undefined`) -> throws `BadRequestException` (400)
 *     BEFORE calling `createImportJobUseCase.execute`.
 *   - a file whose `originalname` does not end with `.zip` (case-insensitive)
 *     -> throws `UnsupportedMediaTypeException` (415) BEFORE calling
 *     `createImportJobUseCase.execute`.
 *   - otherwise calls
 *     `createImportJobUseCase.execute({ userId, fileName: file.originalname, fileBuffer: file.buffer })`,
 *     sets the response status to 202 (`response.status(202)`), and returns
 *     `importJobResponseSchema.parse(mapToResponse(job))` — a plain object
 *     shaped like `ImportJobResponse` (id/status/sourceFormat/fileName/
 *     totalRecords/processedRecords/unresolvedRecords/startedAt/completedAt/
 *     createdAt[/summary]) with NO `userId` and NO `fileChecksum` (the
 *     response schema is `.strict()` — see packages/shared/src/contracts/import.contract.ts).
 *
 * `getImportJob`/`listImportJobs` are thin pass-throughs to their use-cases,
 * mapped through the same `importJobResponseSchema.parse(...)`.
 * ============================================================================
 */

interface UploadedFileLike {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * The controller's real second parameter type is whatever the Green-phase
 * developer declares for `@UploadedFile()` (typically `Express.Multer.File`,
 * which requires `@types/multer` — NOT currently installed in apps/api, see
 * the T-b2 hand-off notes). Deriving the expected type via `Parameters<...>`
 * instead of hardcoding a type name keeps this test decoupled from that
 * choice; the `as unknown as` cast below is only needed because
 * `UploadedFileLike` (this spec's own minimal fixture shape) does not
 * structurally satisfy every field `Express.Multer.File` would require
 * (`encoding`, `stream`, `destination`, `filename`, `path`, ...) — none of
 * which `uploadImport`'s own logic under test ever reads.
 */
type UploadImportFileParam = Parameters<ImportController['uploadImport']>[1];

function asControllerFile(file: UploadedFileLike): UploadImportFileParam {
  return file as unknown as UploadImportFileParam;
}

const USER_ID = 'user-1';

/**
 * ----------------------------------------------------------------------------
 * NOTE FOR THE GREEN-PHASE DEVELOPER — fixture ids must be valid UUIDs
 * ----------------------------------------------------------------------------
 * `mapToResponse` (import.controller.ts) always runs the job through
 * `importJobResponseSchema.parse(...)`, and that schema's `id` field is being
 * tightened from `z.string()` to `z.string().uuid()`
 * (packages/shared/src/contracts/import.contract.ts — see its own spec's
 * "rejects a non-uuid id" test, which this change makes pass). Any fixture
 * id that flows through `uploadImport`/`getImportJob`/`listImportJobs` must
 * therefore already be a syntactically valid UUID, or the controller's own
 * `mapToResponse` call throws a ZodError instead of returning normally —
 * these constants replace the old non-UUID placeholders (`'import-job-1'`,
 * `'job-42'`, `'job-99'`, `'job-a'`, `'job-b'`) for exactly that reason.
 * ----------------------------------------------------------------------------
 */
const DEFAULT_JOB_ID = '018f5e3a-0001-7000-9000-000000000001';
const UPLOADED_JOB_ID = '018f5e3a-0002-7000-9000-000000000042';
const GET_JOB_ID = '018f5e3a-0003-7000-9000-000000000099';
const LIST_JOB_A_ID = '018f5e3a-0004-7000-9000-00000000000a';
const LIST_JOB_B_ID = '018f5e3a-0005-7000-9000-00000000000b';

function buildJobRecord(overrides: Partial<ImportJobRecord> = {}): ImportJobRecord {
  return {
    id: DEFAULT_JOB_ID,
    userId: USER_ID,
    status: 'PENDING',
    sourceFormat: 'v2-consolidated',
    fileName: 'tvtime-export.zip',
    fileChecksum: 'sha256-checksum-abc123',
    totalRecords: 3,
    processedRecords: 0,
    unresolvedRecords: 0,
    startedAt: null,
    completedAt: null,
    createdAt: '2026-07-09T10:00:00.000Z',
    ...overrides,
  };
}

function buildUploadedFile(overrides: Partial<UploadedFileLike> = {}): UploadedFileLike {
  return {
    fieldname: 'file',
    originalname: 'tvtime-export.zip',
    mimetype: 'application/zip',
    size: 1024,
    buffer: Buffer.from('fake-zip-bytes'),
    ...overrides,
  };
}

function createFakeResponse(): { status: jest.Mock<(code: number) => void> } {
  return { status: jest.fn() };
}

function createController() {
  const createImportJobUseCase = {
    execute: jest.fn<CreateImportJobUseCase['execute']>(() => Promise.resolve(buildJobRecord())),
  };
  const getImportJobUseCase = {
    execute: jest.fn<GetImportJobUseCase['execute']>(() => Promise.resolve(buildJobRecord())),
  };
  const listImportJobsUseCase = {
    execute: jest.fn<ListImportJobsUseCase['execute']>(() => Promise.resolve([])),
  };

  const controller = new ImportController(
    createImportJobUseCase as unknown as CreateImportJobUseCase,
    getImportJobUseCase as unknown as GetImportJobUseCase,
    listImportJobsUseCase as unknown as ListImportJobsUseCase,
  );

  return { controller, createImportJobUseCase, getImportJobUseCase, listImportJobsUseCase };
}

describe('ImportController', () => {
  describe('POST / (uploadImport)', () => {
    it('calls CreateImportJobUseCase.execute with userId, fileName and fileBuffer taken from the uploaded file', async () => {
      const { controller, createImportJobUseCase } = createController();
      const file = buildUploadedFile({ originalname: 'my-tvtime-export.zip', buffer: Buffer.from('zip-bytes') });
      const response = createFakeResponse();

      await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(createImportJobUseCase.execute).toHaveBeenCalledWith({
        userId: USER_ID,
        fileName: 'my-tvtime-export.zip',
        fileBuffer: file.buffer,
      });
    });

    it('sets the response status to 202 Accepted on success', async () => {
      const { controller } = createController();
      const file = buildUploadedFile();
      const response = createFakeResponse();

      await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(response.status).toHaveBeenCalledWith(HttpStatus.ACCEPTED);
      expect(response.status).toHaveBeenCalledWith(202);
    });

    it('returns a body that satisfies importJobResponseSchema, with no userId/fileChecksum leak', async () => {
      const { controller, createImportJobUseCase } = createController();
      createImportJobUseCase.execute.mockResolvedValue(
        buildJobRecord({ id: UPLOADED_JOB_ID, status: 'PENDING', totalRecords: 7 }),
      );
      const file = buildUploadedFile();
      const response = createFakeResponse();

      const result = await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      const parsed: ImportJobResponse = importJobResponseSchema.parse(result);
      expect(parsed.id).toBe(UPLOADED_JOB_ID);
      expect(parsed.totalRecords).toBe(7);
      expect(result).not.toHaveProperty('userId');
      expect(result).not.toHaveProperty('fileChecksum');
    });

    it('throws BadRequestException and never calls the use-case when no file is provided', async () => {
      const { controller, createImportJobUseCase } = createController();
      const response = createFakeResponse();

      await expect(
        controller.uploadImport(USER_ID, undefined, response as unknown as Response),
      ).rejects.toThrow(BadRequestException);
      expect(createImportJobUseCase.execute).not.toHaveBeenCalled();
    });

    it('throws UnsupportedMediaTypeException and never calls the use-case for a non-.zip file name', async () => {
      const { controller, createImportJobUseCase } = createController();
      const file = buildUploadedFile({ originalname: 'not-a-zip.txt' });
      const response = createFakeResponse();

      await expect(
        controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response),
      ).rejects.toThrow(UnsupportedMediaTypeException);
      expect(createImportJobUseCase.execute).not.toHaveBeenCalled();
    });

    it('accepts a ".ZIP" (uppercase) extension — the check is case-insensitive', async () => {
      const { controller, createImportJobUseCase } = createController();
      const file = buildUploadedFile({ originalname: 'MY-EXPORT.ZIP' });
      const response = createFakeResponse();

      await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(createImportJobUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: 'MY-EXPORT.ZIP' }),
      );
    });
  });

  describe('GET /:importJobId (getImportJob)', () => {
    it('calls GetImportJobUseCase.execute with (importJobId, userId), in that order', async () => {
      const { controller, getImportJobUseCase } = createController();

      await controller.getImportJob(USER_ID, { importJobId: GET_JOB_ID });

      expect(getImportJobUseCase.execute).toHaveBeenCalledWith(GET_JOB_ID, USER_ID);
    });

    it('returns a body satisfying importJobResponseSchema', async () => {
      const { controller, getImportJobUseCase } = createController();
      getImportJobUseCase.execute.mockResolvedValue(buildJobRecord({ id: GET_JOB_ID }));

      const result = await controller.getImportJob(USER_ID, { importJobId: GET_JOB_ID });

      expect(() => importJobResponseSchema.parse(result)).not.toThrow();
      expect(result.id).toBe(GET_JOB_ID);
    });

    it('propagates ImportJobNotFoundError from the use-case (for ImportErrorFilter to translate to 404)', async () => {
      const { controller, getImportJobUseCase } = createController();
      getImportJobUseCase.execute.mockRejectedValue(new ImportJobNotFoundError());

      await expect(controller.getImportJob(USER_ID, { importJobId: 'missing' })).rejects.toThrow(
        ImportJobNotFoundError,
      );
    });
  });

  describe('GET / (listImportJobs)', () => {
    it('calls ListImportJobsUseCase.execute with the caller userId', async () => {
      const { controller, listImportJobsUseCase } = createController();

      await controller.listImportJobs(USER_ID);

      expect(listImportJobsUseCase.execute).toHaveBeenCalledWith(USER_ID);
    });

    it('returns an array of bodies each satisfying importJobResponseSchema', async () => {
      const { controller, listImportJobsUseCase } = createController();
      listImportJobsUseCase.execute.mockResolvedValue([
        buildJobRecord({ id: LIST_JOB_A_ID }),
        buildJobRecord({ id: LIST_JOB_B_ID, status: 'COMPLETED' }),
      ]);

      const result = await controller.listImportJobs(USER_ID);

      expect(result).toHaveLength(2);
      result.forEach((job) => expect(() => importJobResponseSchema.parse(job)).not.toThrow());
    });

    it('returns an empty array when the use-case returns no jobs', async () => {
      const { controller } = createController();

      const result = await controller.listImportJobs(USER_ID);

      expect(result).toEqual([]);
    });
  });
});

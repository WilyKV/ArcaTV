import { BadRequestException, HttpStatus, UnsupportedMediaTypeException } from '@nestjs/common';
import {
  importJobResponseSchema,
  importRecordListResponseSchema,
  type ImportJobResponse,
} from '@arcatv/shared';
import { describe, expect, it, jest } from '@jest/globals';
import type { Response } from 'express';

import type { ImportJobRecord } from '../application/ports/import-job-repository.port.js';
import type { CreateImportJobUseCase } from '../application/use-cases/create-import-job.use-case.js';
import type { GetImportJobUseCase } from '../application/use-cases/get-import-job.use-case.js';
import type { ListImportJobsUseCase } from '../application/use-cases/list-import-jobs.use-case.js';
import type { ListImportRecordsUseCase } from '../application/use-cases/list-import-records.use-case.js';
import type { ResolveImportRecordUseCase } from '../application/use-cases/resolve-import-record.use-case.js';
import type { RetryUnresolvedRecordsUseCase } from '../application/use-cases/retry-unresolved-records.use-case.js';
import type { ResolveImportLocalUseCase } from '../application/use-cases/resolve-import-local.use-case.js';
import { ImportJobNotFoundError, ImportJobProcessingError } from '../domain/errors.js';
import type { ImportJobScheduler } from './import-job.scheduler.js';
import { MAX_IMPORT_FILE_NAME_LENGTH } from './import-limits.constants.js';
import { ImportController } from './import.controller.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-b2 — HTTP boundary; UPDATED
 * for T-f5 — async trigger, ADR-0011)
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
 *       scheduler: ImportJobScheduler,                      // NEW — T-f5
 *     );
 *
 *     // POST / — @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_FILE_SIZE_BYTES, files: 1 } }))
 *     // AFTER createImportJobUseCase.execute resolves, calls
 *     // `this.scheduler.enqueue(job.id, userId)` — fire-and-forget, NOT
 *     // awaited — then sets 202 and returns. See import-job.scheduler.spec.ts
 *     // for ImportJobScheduler's own contract (mutex, no-FAILED-on-error,
 *     // boot resume).
 *     uploadImport(userId: string, file: Express.Multer.File | undefined, response: Response): Promise<ImportJobResponse>;
 *
 *     // GET /:importJobId
 *     getImportJob(userId: string, params: { importJobId: string }): Promise<ImportJobResponse>;
 *
 *     // GET /
 *     listImportJobs(userId: string): Promise<ImportJobResponse[]>;
 *   }
 *
 * DECISION — enqueue on EVERY successful upload, including an idempotent
 * checksum re-upload (`createImportJobUseCase.execute` returning an
 * already-existing, possibly already-COMPLETED job): `CreateImportJobInput`'s
 * return value carries no `created`/`isNew` flag today, and adding one is not
 * required. `scheduler.enqueue` is safe to call unconditionally because BOTH
 * downstream guards already make a redundant trigger a pure no-op:
 *   (1) `ImportJobScheduler`'s own per-jobId in-flight `Set` mutex collapses
 *       concurrent enqueues of the same job into a single `execute()` call;
 *   (2) `ProcessImportJobUseCase.execute`'s `RUNNABLE_JOB_STATUSES` guard
 *       (PENDING/PROCESSING only) short-circuits as a complete no-op for a
 *       job that is already COMPLETED/COMPLETED_WITH_ERRORS/FAILED.
 * This is simpler and strictly safer than conditionally skipping `enqueue`
 * based on some newly-invented "was this job freshly created" signal — see
 * the "idempotent re-upload still enqueues" test below.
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
  const scheduler = {
    enqueue: jest.fn<ImportJobScheduler['enqueue']>((_jobId: string, _userId: string) => undefined),
  };
  // Feature B (T-h1/T-h2): two NEW use-cases. They are appended to the
  // ImportController constructor AFTER `scheduler` (additive — the existing
  // create/get/list/scheduler order is unchanged):
  //   constructor(create, get, list, scheduler, listImportRecords, retryUnresolved)
  const listImportRecordsUseCase = {
    execute: jest.fn<ListImportRecordsUseCase['execute']>(() =>
      Promise.resolve({ items: [], nextCursor: null }),
    ),
  };
  const retryUnresolvedRecordsUseCase = {
    execute: jest.fn<RetryUnresolvedRecordsUseCase['execute']>(() =>
      Promise.resolve({ job: buildJobRecord({ status: 'PENDING', completedAt: null }), requeued: true }),
    ),
  };
  const resolveImportRecordUseCase = {
    execute: jest.fn<ResolveImportRecordUseCase['execute']>(() =>
      Promise.resolve(buildJobRecord({ status: 'COMPLETED', unresolvedRecords: 0 })),
    ),
  };
  const resolveImportLocalUseCase = {
    execute: jest.fn<ResolveImportLocalUseCase['execute']>(() =>
      Promise.resolve({
        summary: { shows: 0, episodesWatched: 0, movies: 0, favorites: 0, ratings: 0, lists: 0, unresolved: 0 },
        trackedShows: [],
        trackedMovies: [],
        episodeWatches: [],
        favorites: [],
        ratings: [],
        lists: [],
        unresolved: [],
      }),
    ),
  };

  const controller = new ImportController(
    createImportJobUseCase as unknown as CreateImportJobUseCase,
    getImportJobUseCase as unknown as GetImportJobUseCase,
    listImportJobsUseCase as unknown as ListImportJobsUseCase,
    scheduler as unknown as ImportJobScheduler,
    listImportRecordsUseCase as unknown as ListImportRecordsUseCase,
    retryUnresolvedRecordsUseCase as unknown as RetryUnresolvedRecordsUseCase,
    resolveImportRecordUseCase as unknown as ResolveImportRecordUseCase,
    resolveImportLocalUseCase as unknown as ResolveImportLocalUseCase,
  );

  return {
    controller,
    createImportJobUseCase,
    getImportJobUseCase,
    listImportJobsUseCase,
    scheduler,
    listImportRecordsUseCase,
    retryUnresolvedRecordsUseCase,
    resolveImportRecordUseCase,
  };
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

  describe('scheduler wiring (T-f5 — async processing trigger, ADR-0011)', () => {
    it('calls scheduler.enqueue with the CREATED job\'s id and the current userId, AFTER createImportJobUseCase.execute resolves', async () => {
      const { controller, createImportJobUseCase, scheduler } = createController();
      createImportJobUseCase.execute.mockResolvedValue(buildJobRecord({ id: UPLOADED_JOB_ID, status: 'PENDING' }));
      const file = buildUploadedFile();
      const response = createFakeResponse();

      await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(scheduler.enqueue).toHaveBeenCalledTimes(1);
      expect(scheduler.enqueue).toHaveBeenCalledWith(UPLOADED_JOB_ID, USER_ID);
    });

    it('still returns the 202 response and the mapped body even though enqueue is fire-and-forget (not awaited)', async () => {
      const { controller, scheduler } = createController();
      const file = buildUploadedFile();
      const response = createFakeResponse();

      const result = await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(response.status).toHaveBeenCalledWith(HttpStatus.ACCEPTED);
      expect(() => importJobResponseSchema.parse(result)).not.toThrow();
      expect(scheduler.enqueue).toHaveBeenCalledTimes(1);
    });

    it('does NOT call scheduler.enqueue when the upload is rejected before createImportJobUseCase.execute runs (no file)', async () => {
      const { controller, scheduler } = createController();
      const response = createFakeResponse();

      await expect(
        controller.uploadImport(USER_ID, undefined, response as unknown as Response),
      ).rejects.toThrow(BadRequestException);
      expect(scheduler.enqueue).not.toHaveBeenCalled();
    });

    it('still calls scheduler.enqueue when createImportJobUseCase returns an ALREADY-COMPLETED job (idempotent checksum re-upload) — safe no-op via ProcessImportJobUseCase\'s RUNNABLE_JOB_STATUSES guard + the scheduler\'s own mutex (see DECISION in this file\'s header note)', async () => {
      const { controller, createImportJobUseCase, scheduler } = createController();
      createImportJobUseCase.execute.mockResolvedValue(
        buildJobRecord({ id: UPLOADED_JOB_ID, status: 'COMPLETED' }),
      );
      const file = buildUploadedFile();
      const response = createFakeResponse();

      const result = await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(scheduler.enqueue).toHaveBeenCalledWith(UPLOADED_JOB_ID, USER_ID);
      expect(response.status).toHaveBeenCalledWith(HttpStatus.ACCEPTED);
      expect(() => importJobResponseSchema.parse(result)).not.toThrow();
    });
  });

  describe('fileName length bound (reliability tech-debt item 2, defense-in-depth)', () => {
    /**
     * ==========================================================================
     * NOTE FOR THE GREEN-PHASE DEVELOPER — fileName length hardening
     * (post-T-b2 merge, security review follow-up)
     * ==========================================================================
     * `file.originalname` is fully attacker/client-controlled (an HTTP
     * multipart field the browser lets JS set to anything) and is currently
     * stored/echoed VERBATIM as `fileName` — `uploadImport` passes it straight
     * through to `createImportJobUseCase.execute({ fileName: file.originalname, ... })`
     * with no upper bound, which then flows unmodified into
     * `ImportJobRepositoryPort.create` -> Prisma `importJob.fileName` and back
     * out through every `ImportJobResponse` (upload/get/list).
     *
     * DECISION: truncate, do NOT reject. A wrong/excessive fileName is not a
     * validity signal about the ARCHIVE itself (unlike the `.zip` extension
     * check, which does gate acceptance) — it's purely a display label, never
     * used for a filesystem path or a lookup key, so failing the whole upload
     * over an oversized string would only punish the user for something that
     * doesn't affect import correctness. Truncating keeps the upload
     * succeeding (consistent with this module's general tolerant-parsing
     * philosophy — see domain/parsing/csv.reader.ts's own doc comment: "None
     * of that may ever throw") while still bounding worst-case storage/
     * response-payload size — pure defense-in-depth, not a functional gate.
     *
     * New production symbol required:
     *
     *   // apps/api/src/import/interface/import-limits.constants.ts
     *   // (already exists — add this SECOND export alongside
     *   // MAX_IMPORT_FILE_SIZE_BYTES, do not replace it)
     *   export const MAX_IMPORT_FILE_NAME_LENGTH = 255; // a conventional
     *     filesystem-safe filename length bound (ext4/NTFS/APFS component
     *     limits all sit at or above this), generous for any real TV Time
     *     export filename while bounding the worst case.
     *
     * `ImportController.uploadImport` (import.controller.ts) must truncate
     * the fileName it hands to `createImportJobUseCase.execute` to at most
     * `MAX_IMPORT_FILE_NAME_LENGTH` UTF-16 code units, e.g.:
     *
     *   const fileName = file.originalname.length > MAX_IMPORT_FILE_NAME_LENGTH
     *     ? file.originalname.slice(0, MAX_IMPORT_FILE_NAME_LENGTH)
     *     : file.originalname;
     *
     * ORDERING MATTERS: `assertValidUpload` (the existing `.zip` extension
     * check) MUST keep running against the FULL, UNTRUNCATED
     * `file.originalname` — truncating first could slice off a trailing
     * `.zip` on an otherwise-valid long filename and wrongly 415 it. Only the
     * value passed onward to `createImportJobUseCase.execute` (and therefore
     * eventually persisted/returned) is truncated; the extension gate is
     * unaffected by this change (see the existing "accepts a .ZIP (uppercase)
     * extension" test above, which must keep passing unmodified).
     *
     * `importJobResponseSchema.fileName` (packages/shared/src/contracts/
     * import.contract.ts) is currently a bare `z.string().nullable()` with NO
     * length constraint, so a 255-char fileName already parses fine today —
     * the test below is a forward-looking regression guard, not something
     * requiring a shared-contract change to go green. IF the Green-phase
     * developer also wants to tighten `fileName` to `z.string().max(255)
     * .nullable()` for defense-in-depth at the contract boundary too, that is
     * a reasonable follow-up — but do NOT do it as part of satisfying THIS
     * spec (it isn't required to turn these tests green, and the existing
     * shared-contract spec/fixtures were deliberately left untouched here to
     * avoid an unrelated cross-package break).
     * ==========================================================================
     */

    it('MAX_IMPORT_FILE_NAME_LENGTH is exactly 255 (a conventional filesystem-safe filename length bound)', () => {
      expect(MAX_IMPORT_FILE_NAME_LENGTH).toBe(255);
    });

    it('truncates an originalname longer than MAX_IMPORT_FILE_NAME_LENGTH to exactly that length before calling the use-case', async () => {
      const { controller, createImportJobUseCase } = createController();
      const overlongName = `${'a'.repeat(300)}.zip`;
      const file = buildUploadedFile({ originalname: overlongName });
      const response = createFakeResponse();

      await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(createImportJobUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: overlongName.slice(0, MAX_IMPORT_FILE_NAME_LENGTH) }),
      );
      const calledFileName = createImportJobUseCase.execute.mock.calls[0]?.[0]?.fileName;
      expect(calledFileName).toHaveLength(MAX_IMPORT_FILE_NAME_LENGTH);
    });

    it('still validates the .zip extension against the FULL, untruncated originalname (an overlong but validly-.zip-suffixed name is still accepted)', async () => {
      const { controller, createImportJobUseCase } = createController();
      const overlongValidZip = `${'a'.repeat(300)}.zip`;
      const file = buildUploadedFile({ originalname: overlongValidZip });
      const response = createFakeResponse();

      await expect(
        controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response),
      ).resolves.toBeDefined();
      expect(createImportJobUseCase.execute).toHaveBeenCalledTimes(1);
    });

    it('does NOT modify an originalname at or under MAX_IMPORT_FILE_NAME_LENGTH (non-regression)', async () => {
      const { controller, createImportJobUseCase } = createController();
      const exactLengthName = `${'a'.repeat(MAX_IMPORT_FILE_NAME_LENGTH - 4)}.zip`;
      expect(exactLengthName).toHaveLength(MAX_IMPORT_FILE_NAME_LENGTH);
      const file = buildUploadedFile({ originalname: exactLengthName });
      const response = createFakeResponse();

      await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(createImportJobUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: exactLengthName }),
      );
    });

    it('leaves an ordinary short fileName like "tvtime-export.zip" completely untouched (non-regression)', async () => {
      const { controller, createImportJobUseCase } = createController();
      const file = buildUploadedFile({ originalname: 'tvtime-export.zip' });
      const response = createFakeResponse();

      await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(createImportJobUseCase.execute).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: 'tvtime-export.zip' }),
      );
    });

    it('accepts a persisted job whose fileName is exactly MAX_IMPORT_FILE_NAME_LENGTH characters long — the mapped response still satisfies importJobResponseSchema', async () => {
      const { controller, createImportJobUseCase } = createController();
      const maxLengthFileName = 'a'.repeat(MAX_IMPORT_FILE_NAME_LENGTH);
      createImportJobUseCase.execute.mockResolvedValue(buildJobRecord({ fileName: maxLengthFileName }));
      const file = buildUploadedFile();
      const response = createFakeResponse();

      const result = await controller.uploadImport(USER_ID, asControllerFile(file), response as unknown as Response);

      expect(() => importJobResponseSchema.parse(result)).not.toThrow();
      expect(result.fileName).toBe(maxLengthFileName);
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

  /**
   * ==========================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — Feature B (T-h1: VOIR unresolved)
   * ==========================================================================
   * NEW route on ImportController:
   *
   *   // GET /:importJobId/records
   *   @Get(':importJobId/records')
   *   listImportRecords(
   *     @CurrentUser() userId: string,
   *     @Param() params: ImportJobIdParamDto,
   *     @Query() query: ImportRecordsQueryDto,     // NEW dto, see below
   *   ): Promise<ImportRecordListResponse>;
   *
   * The query DTO wraps the shared schema (mirrors LibraryQueryDto):
   *   // apps/api/src/import/interface/dto/import-records-query.dto.ts
   *   export class ImportRecordsQueryDto extends createZodDto(importRecordsQuerySchema) {}
   *
   * The handler calls
   *   `listImportRecordsUseCase.execute({ jobId: params.importJobId, userId,
   *      status: query.status, afterId: query.afterId, take: query.take })`
   * and returns `importRecordListResponseSchema.parse(result)`. Isolation is
   * the use-case's job (findById(jobId, userId) -> ImportJobNotFoundError ->
   * 404 via ImportErrorFilter). NO userId ever comes from the param/query.
   * ==========================================================================
   */
  describe('GET /:importJobId/records (listImportRecords)', () => {
    const RECORDS_JOB_ID = '018f5e3a-0006-7000-9000-0000000000c0';
    const RECORD_ITEM = {
      id: '018f5e3a-0006-7000-9000-0000000000c1',
      rowNumber: 3,
      resolutionNote: 'No TMDB match',
      fileTag: 'tracking-prod-records-v2.csv',
      title: 'Fargo',
      mediaType: 'show' as const,
    };

    it('calls the use-case with { jobId, userId, status, afterId, take } threaded from param + query', async () => {
      const { controller, listImportRecordsUseCase } = createController();

      await controller.listImportRecords(
        USER_ID,
        { importJobId: RECORDS_JOB_ID },
        { status: 'UNRESOLVED', afterId: '018f5e3a-0006-7000-9000-0000000000b0', take: 25 },
      );

      expect(listImportRecordsUseCase.execute).toHaveBeenCalledWith({
        jobId: RECORDS_JOB_ID,
        userId: USER_ID,
        status: 'UNRESOLVED',
        afterId: '018f5e3a-0006-7000-9000-0000000000b0',
        take: 25,
      });
    });

    it('returns a body satisfying importRecordListResponseSchema', async () => {
      const { controller, listImportRecordsUseCase } = createController();
      listImportRecordsUseCase.execute.mockResolvedValue({ items: [RECORD_ITEM], nextCursor: RECORD_ITEM.id });

      const result = await controller.listImportRecords(
        USER_ID,
        { importJobId: RECORDS_JOB_ID },
        { status: 'UNRESOLVED', take: 1 },
      );

      expect(() => importRecordListResponseSchema.parse(result)).not.toThrow();
      expect(result.items).toHaveLength(1);
      expect(result.nextCursor).toBe(RECORD_ITEM.id);
    });

    it('returns the empty page verbatim (items:[], nextCursor:null) when the job has no records in that status', async () => {
      const { controller } = createController();

      const result = await controller.listImportRecords(
        USER_ID,
        { importJobId: RECORDS_JOB_ID },
        { status: 'UNRESOLVED', take: 50 },
      );

      expect(result).toEqual({ items: [], nextCursor: null });
    });

    it('propagates ImportJobNotFoundError from the use-case (ImportErrorFilter -> 404, isolation)', async () => {
      const { controller, listImportRecordsUseCase } = createController();
      listImportRecordsUseCase.execute.mockRejectedValue(new ImportJobNotFoundError());

      await expect(
        controller.listImportRecords(USER_ID, { importJobId: RECORDS_JOB_ID }, { status: 'UNRESOLVED', take: 50 }),
      ).rejects.toThrow(ImportJobNotFoundError);
    });
  });

  /**
   * ==========================================================================
   * NOTE FOR THE GREEN-PHASE DEVELOPER — Feature B (T-h2: RETENTER unresolved)
   * ==========================================================================
   * NEW route on ImportController:
   *
   *   // POST /:importJobId/retry
   *   @Post(':importJobId/retry')
   *   @UseGuards(ThrottlerGuard)
   *   @Throttle({ 'import-mutation': { limit: 20, ttl: 60_000 } })  // same bucket as upload
   *   @SkipThrottle(SKIPPED_THROTTLER_BUCKETS)                       // same skip set as upload
   *   retryImport(
   *     @CurrentUser() userId: string,
   *     @Param() params: ImportJobIdParamDto,
   *     @Res({ passthrough: true }) response: Response,
   *   ): Promise<ImportJobResponse>;
   *
   * Handler:
   *   const result = await retryUnresolvedRecordsUseCase.execute({ jobId: params.importJobId, userId });
   *   if (result.requeued) { this.scheduler.enqueue(params.importJobId, userId); } // fire-and-forget, like uploadImport
   *   response.status(HttpStatus.ACCEPTED);   // 202 in BOTH the requeued and the no-op case
   *   return mapToResponse(result.job);
   *
   * HTTP-STATUS DECISION (documented): the retry endpoint ALWAYS answers 202
   * Accepted — including the idempotent no-op (0 unresolved records), where it
   * returns the job UNCHANGED and does NOT enqueue. Rationale: the caller's
   * intent ("please retry this job") was accepted either way; whether any
   * background work was actually scheduled is an internal detail the client
   * should not have to branch on. 202-always keeps the client contract
   * uniform and matches uploadImport's own 202. (200 on the no-op was the
   * considered alternative; rejected to avoid a status the client must
   * special-case.) On PENDING/PROCESSING the use-case throws
   * ImportJobProcessingError -> 409 (see import-error.filter.spec.ts); on an
   * unknown/other-user job it throws ImportJobNotFoundError -> 404.
   * ==========================================================================
   */
  describe('POST /:importJobId/retry (retryImport)', () => {
    const RETRY_JOB_ID = '018f5e3a-0007-7000-9000-0000000000d0';

    it('calls the retry use-case with { jobId, userId }', async () => {
      const { controller, retryUnresolvedRecordsUseCase } = createController();
      const response = createFakeResponse();

      await controller.retryImport(USER_ID, { importJobId: RETRY_JOB_ID }, response as unknown as Response);

      expect(retryUnresolvedRecordsUseCase.execute).toHaveBeenCalledWith({ jobId: RETRY_JOB_ID, userId: USER_ID });
    });

    it('enqueues re-processing (jobId, userId) when the use-case reports requeued:true, then returns 202 + the PENDING job', async () => {
      const { controller, retryUnresolvedRecordsUseCase, scheduler } = createController();
      retryUnresolvedRecordsUseCase.execute.mockResolvedValue({
        job: buildJobRecord({ id: RETRY_JOB_ID, status: 'PENDING', completedAt: null }),
        requeued: true,
      });
      const response = createFakeResponse();

      const result = await controller.retryImport(USER_ID, { importJobId: RETRY_JOB_ID }, response as unknown as Response);

      expect(scheduler.enqueue).toHaveBeenCalledWith(RETRY_JOB_ID, USER_ID);
      expect(response.status).toHaveBeenCalledWith(HttpStatus.ACCEPTED);
      const parsed: ImportJobResponse = importJobResponseSchema.parse(result);
      expect(parsed.status).toBe('PENDING');
      expect(parsed.id).toBe(RETRY_JOB_ID);
      expect(result).not.toHaveProperty('userId');
    });

    it('does NOT enqueue on the idempotent no-op (requeued:false) but still answers 202 with the unchanged job', async () => {
      const { controller, retryUnresolvedRecordsUseCase, scheduler } = createController();
      retryUnresolvedRecordsUseCase.execute.mockResolvedValue({
        job: buildJobRecord({ id: RETRY_JOB_ID, status: 'COMPLETED', processedRecords: 3, unresolvedRecords: 0 }),
        requeued: false,
      });
      const response = createFakeResponse();

      const result = await controller.retryImport(USER_ID, { importJobId: RETRY_JOB_ID }, response as unknown as Response);

      expect(scheduler.enqueue).not.toHaveBeenCalled();
      expect(response.status).toHaveBeenCalledWith(HttpStatus.ACCEPTED);
      expect(() => importJobResponseSchema.parse(result)).not.toThrow();
      expect(result.status).toBe('COMPLETED');
    });

    it('propagates ImportJobProcessingError (409) and never enqueues when the job is still running', async () => {
      const { controller, retryUnresolvedRecordsUseCase, scheduler } = createController();
      retryUnresolvedRecordsUseCase.execute.mockRejectedValue(new ImportJobProcessingError());
      const response = createFakeResponse();

      await expect(
        controller.retryImport(USER_ID, { importJobId: RETRY_JOB_ID }, response as unknown as Response),
      ).rejects.toThrow(ImportJobProcessingError);
      expect(scheduler.enqueue).not.toHaveBeenCalled();
    });

    it('propagates ImportJobNotFoundError (404) and never enqueues for an unknown / other-user job', async () => {
      const { controller, retryUnresolvedRecordsUseCase, scheduler } = createController();
      retryUnresolvedRecordsUseCase.execute.mockRejectedValue(new ImportJobNotFoundError());
      const response = createFakeResponse();

      await expect(
        controller.retryImport(USER_ID, { importJobId: RETRY_JOB_ID }, response as unknown as Response),
      ).rejects.toThrow(ImportJobNotFoundError);
      expect(scheduler.enqueue).not.toHaveBeenCalled();
    });
  });
});

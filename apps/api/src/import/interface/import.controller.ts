import {
  BadRequestException,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UnsupportedMediaTypeException,
  UseFilters,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  importJobResponseSchema,
  importRecordListResponseSchema,
  resolveLocalImportResponseSchema,
  type ImportJobResponse,
  type ImportRecordListResponse,
  type ResolveLocalImportResponse,
} from '@arcatv/shared';
import type { Response } from 'express';

import { CurrentUser } from '../../common/auth/current-user.decorator.js';
import type { ImportJobRecord } from '../application/ports/import-job-repository.port.js';
import { CreateImportJobUseCase } from '../application/use-cases/create-import-job.use-case.js';
import { ResolveImportLocalUseCase } from '../application/use-cases/resolve-import-local.use-case.js';
import { GetImportJobUseCase } from '../application/use-cases/get-import-job.use-case.js';
import { ListImportJobsUseCase } from '../application/use-cases/list-import-jobs.use-case.js';
import { ListImportRecordsUseCase } from '../application/use-cases/list-import-records.use-case.js';
import { ResolveImportRecordUseCase } from '../application/use-cases/resolve-import-record.use-case.js';
import { RetryUnresolvedRecordsUseCase } from '../application/use-cases/retry-unresolved-records.use-case.js';
import { ImportJobIdParamDto } from './dto/import-job-id-param.dto.js';
import { ImportJobRecordParamDto } from './dto/import-job-record-param.dto.js';
import { ImportRecordsQueryDto } from './dto/import-records-query.dto.js';
import { ImportErrorFilter } from './import-error.filter.js';
import { ImportJobScheduler } from './import-job.scheduler.js';
import { MAX_IMPORT_FILE_NAME_LENGTH, MAX_IMPORT_FILE_SIZE_BYTES } from './import-limits.constants.js';

const ZIP_EXTENSION_PATTERN = /\.zip$/i;
const UPLOAD_LIMITS = { fileSize: MAX_IMPORT_FILE_SIZE_BYTES, files: 1, fields: 0 };

/** Every OTHER named throttler bucket — must be skipped on `uploadImport`. */
const SKIPPED_THROTTLER_BUCKETS = {
  default: true,
  'catalog-search': true,
  'catalog-detail': true,
  'tracking-mutation': true,
  'favorites-mutation': true,
  'lists-mutation': true,
  'ratings-mutation': true,
} as const;

function mapToResponse(job: ImportJobRecord): ImportJobResponse {
  return importJobResponseSchema.parse({
    id: job.id,
    status: job.status,
    sourceFormat: job.sourceFormat,
    fileName: job.fileName,
    totalRecords: job.totalRecords,
    processedRecords: job.processedRecords,
    unresolvedRecords: job.unresolvedRecords,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    createdAt: job.createdAt,
  });
}

function assertValidUpload(file: Express.Multer.File | undefined): asserts file is Express.Multer.File {
  if (file === undefined) {
    throw new BadRequestException('No file was uploaded.');
  }
  if (!ZIP_EXTENSION_PATTERN.test(file.originalname)) {
    throw new UnsupportedMediaTypeException('Only .zip files are accepted.');
  }
}

/**
 * Truncates an attacker/client-controlled `originalname` to a bounded
 * display-label length. Never rejects — a wrong/excessive fileName is not a
 * validity signal about the archive itself, purely defense-in-depth against
 * unbounded storage/response-payload size (reliability tech-debt item 2).
 */
function boundFileNameLength(originalName: string): string {
  return originalName.length > MAX_IMPORT_FILE_NAME_LENGTH
    ? originalName.slice(0, MAX_IMPORT_FILE_NAME_LENGTH)
    : originalName;
}

/**
 * Thin HTTP boundary over the `import` use-cases (mirrors TrackingController/
 * CatalogController): error translation to `ImportErrorFilter`
 * (`@UseFilters`). NOT `@Public()` — every route requires the global
 * `JwtAuthGuard`'s bearer token, and `userId` is read exclusively from
 * `@CurrentUser()`, never the body/query/path.
 */
@Controller('import')
@UseFilters(ImportErrorFilter)
export class ImportController {
  private readonly activeUploads = new Set<string>();
  constructor(
    private readonly createImportJobUseCase: CreateImportJobUseCase,
    private readonly getImportJobUseCase: GetImportJobUseCase,
    private readonly listImportJobsUseCase: ListImportJobsUseCase,
    private readonly scheduler: ImportJobScheduler,
    private readonly listImportRecordsUseCase: ListImportRecordsUseCase,
    private readonly retryUnresolvedRecordsUseCase: RetryUnresolvedRecordsUseCase,
    private readonly resolveImportRecordUseCase: ResolveImportRecordUseCase,
    private readonly resolveImportLocalUseCase: ResolveImportLocalUseCase,
  ) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'import-mutation': { limit: 20, ttl: 60_000 } })
  @SkipThrottle(SKIPPED_THROTTLER_BUCKETS)
  @UseInterceptors(FileInterceptor('file', { limits: UPLOAD_LIMITS }))
  async uploadImport(
    @CurrentUser() userId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ImportJobResponse> {
    assertValidUpload(file);

    const job = await this.withUploadSlot(userId, () => this.createImportJobUseCase.execute({
      userId,
      fileName: boundFileNameLength(file.originalname),
      fileBuffer: file.buffer,
    }));
    this.scheduler.enqueue(job.id, userId);
    response.status(HttpStatus.ACCEPTED);
    return mapToResponse(job);
  }

  /**
   * Local-First import (server as stateless resolver): parses + resolves the
   * archive against TMDB and RETURNS the tmdbId-keyed payload for the browser
   * to write into its on-device stores. Persists nothing user-scoped. `userId`
   * is required only to enforce authentication (global JwtAuthGuard) — no data
   * is stored against it. Synchronous: appropriate for a personal export.
   */
  @Post('resolve-local')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'import-mutation': { limit: 20, ttl: 60_000 } })
  @SkipThrottle(SKIPPED_THROTTLER_BUCKETS)
  @UseInterceptors(FileInterceptor('file', { limits: UPLOAD_LIMITS }))
  async resolveLocalImport(
    @CurrentUser() userId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<ResolveLocalImportResponse> {
    assertValidUpload(file);
    const result = await this.withUploadSlot(userId, () => this.resolveImportLocalUseCase.execute({ fileBuffer: file.buffer }));
    return resolveLocalImportResponseSchema.parse(result);
  }

  private async withUploadSlot<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    if (this.activeUploads.has(userId) || this.activeUploads.size >= 2) {
      throw new HttpException('Import is busy. Please retry later.', HttpStatus.TOO_MANY_REQUESTS);
    }
    this.activeUploads.add(userId);
    try {
      return await operation();
    } finally {
      this.activeUploads.delete(userId);
    }
  }

  @Get(':importJobId')
  async getImportJob(
    @CurrentUser() userId: string,
    @Param() params: ImportJobIdParamDto,
  ): Promise<ImportJobResponse> {
    const job = await this.getImportJobUseCase.execute(params.importJobId, userId);
    return mapToResponse(job);
  }

  @Get()
  async listImportJobs(@CurrentUser() userId: string): Promise<ImportJobResponse[]> {
    const jobs = await this.listImportJobsUseCase.execute(userId);
    return jobs.map((job) => mapToResponse(job));
  }

  @Get(':importJobId/records')
  async listImportRecords(
    @CurrentUser() userId: string,
    @Param() params: ImportJobIdParamDto,
    @Query() query: ImportRecordsQueryDto,
  ): Promise<ImportRecordListResponse> {
    const result = await this.listImportRecordsUseCase.execute({
      jobId: params.importJobId,
      userId,
      status: query.status,
      ...(query.afterId !== undefined ? { afterId: query.afterId } : {}),
      take: query.take,
    });
    return importRecordListResponseSchema.parse(result);
  }

  @Post(':importJobId/retry')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'import-mutation': { limit: 20, ttl: 60_000 } })
  @SkipThrottle(SKIPPED_THROTTLER_BUCKETS)
  async retryImport(
    @CurrentUser() userId: string,
    @Param() params: ImportJobIdParamDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ImportJobResponse> {
    const result = await this.retryUnresolvedRecordsUseCase.execute({ jobId: params.importJobId, userId });
    if (result.requeued) {
      this.scheduler.enqueue(params.importJobId, userId);
    }
    response.status(HttpStatus.ACCEPTED);
    return mapToResponse(result.job);
  }

  /**
   * Mark one UNRESOLVED record as manually resolved (the user re-added it by
   * hand via the search proposal), dropping it from the failures list and
   * decrementing the job's unresolved count. Returns the refreshed job.
   */
  @Post(':importJobId/records/:recordId/resolve')
  @UseGuards(ThrottlerGuard)
  @Throttle({ 'import-mutation': { limit: 20, ttl: 60_000 } })
  @SkipThrottle(SKIPPED_THROTTLER_BUCKETS)
  async resolveImportRecord(
    @CurrentUser() userId: string,
    @Param() params: ImportJobRecordParamDto,
  ): Promise<ImportJobResponse> {
    const job = await this.resolveImportRecordUseCase.execute({
      jobId: params.importJobId,
      recordId: params.recordId,
      userId,
    });
    return mapToResponse(job);
  }
}

import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';

import type { ImportJobRepositoryPort } from '../application/ports/import-job-repository.port.js';
import type { ProcessImportJobUseCase } from '../application/use-cases/process-import-job.use-case.js';

/**
 * T-f5 (ADR-0011): async processing trigger + boot resume for import jobs.
 *
 * `enqueue` is fire-and-forget (never awaited by callers) so the HTTP
 * upload request can return 202 immediately. A per-jobId in-flight `Set`
 * mutex collapses concurrent triggers for the same job (e.g. an idempotent
 * checksum re-upload firing `enqueue` again) into a single `execute()` call.
 *
 * On Nest bootstrap, `resumeAll` re-triggers every job left PENDING/
 * PROCESSING by a crash/restart — processed sequentially, one boot sweep at
 * a time, each with its OWN `userId` (never cross-user).
 *
 * A rejection from `execute` is caught and logged WITHOUT the raw error
 * message/stack (only the error's class name) — mirrors
 * `ProcessImportJobUseCase.markUnresolvedUnexpected`'s PII-safety reasoning.
 * No FAILED transition happens here (ADR-0011): the job is left PROCESSING
 * and picked back up by the next boot's `resumeAll`.
 */
@Injectable()
export class ImportJobScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(ImportJobScheduler.name);
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly processImportJob: Pick<ProcessImportJobUseCase, 'execute'>,
    private readonly jobRepository: Pick<ImportJobRepositoryPort, 'findAllRunnable'>,
  ) {}

  enqueue(jobId: string, userId: string): void {
    void this.run(jobId, userId);
  }

  onApplicationBootstrap(): void {
    void this.resumeAll();
  }

  private async resumeAll(): Promise<void> {
    // Boot resume is fire-and-forget (`void this.resumeAll()`), so any rejection
    // here — most importantly `findAllRunnable()` failing because the DB is
    // unreachable at startup — would surface as an unhandled rejection and take
    // the whole process down. The boot sweep must never crash the app (ADR-0011
    // resilience): swallow and log the error class only (PII-safe, same as the
    // per-job catch below); the jobs stay runnable and are retried next boot.
    let runnable: Array<{ id: string; userId: string }>;
    try {
      runnable = await this.jobRepository.findAllRunnable();
    } catch (err) {
      this.logger.error({ phase: 'resumeAll', errorName: err instanceof Error ? err.constructor.name : 'UnknownError' });
      return;
    }
    for (const job of runnable) {
      await this.run(job.id, job.userId);
    }
  }

  private async run(jobId: string, userId: string): Promise<void> {
    if (this.inFlight.has(jobId)) {
      return;
    }
    this.inFlight.add(jobId);
    try {
      await this.processImportJob.execute(jobId, userId);
    } catch (err) {
      this.logger.error({ jobId, errorName: err instanceof Error ? err.constructor.name : 'UnknownError' });
    } finally {
      this.inFlight.delete(jobId);
    }
  }
}

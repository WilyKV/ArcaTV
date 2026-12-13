import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';

import type { ImportJobRepositoryPort } from '../application/ports/import-job-repository.port.js';
import type { ProcessImportJobUseCase } from '../application/use-cases/process-import-job.use-case.js';

/**
 * T-f5 (ADR-0011): async processing trigger + boot resume for import jobs.
 *
 * `enqueue` is fire-and-forget (never awaited by callers) so the HTTP
 * upload request can return 202 immediately. The local queue runs one job
 * at a time and collapses duplicate triggers before they reach the worker.
 *
 * On Nest bootstrap, `resumeAll` re-triggers every job left PENDING/
 * PROCESSING by a crash/restart, each with its own `userId`.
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
  private readonly scheduled = new Set<string>();
  private readonly waiting: Array<{ id: string; userId: string }> = [];
  private running = false;

  constructor(
    private readonly processImportJob: Pick<ProcessImportJobUseCase, 'execute'>,
    private readonly jobRepository: Pick<ImportJobRepositoryPort, 'findAllRunnable'>,
  ) {}

  enqueue(jobId: string, userId: string): void {
    if (this.scheduled.has(jobId)) return;
    this.scheduled.add(jobId);
    this.waiting.push({ id: jobId, userId });
    this.drain();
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
      this.enqueue(job.id, job.userId);
    }
  }

  private drain(): void {
    if (this.running) return;
    const job = this.waiting.shift();
    if (job === undefined) return;
    this.running = true;
    void this.run(job.id, job.userId);
  }

  private async run(jobId: string, userId: string): Promise<void> {
    try {
      await this.processImportJob.execute(jobId, userId);
    } catch (err) {
      this.logger.error({ jobId, errorName: err instanceof Error ? err.constructor.name : 'UnknownError' });
    } finally {
      this.scheduled.delete(jobId);
      this.running = false;
      this.drain();
    }
  }
}

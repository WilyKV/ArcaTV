import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { ImportJobRepositoryPort } from '../application/ports/import-job-repository.port.js';
import type { ProcessImportJobUseCase } from '../application/use-cases/process-import-job.use-case.js';
import { ImportJobScheduler } from './import-job.scheduler.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER (tranche T-f5 — async trigger + boot
 * resume, ADR-0011)
 * ============================================================================
 * New production file: `apps/api/src/import/interface/import-job.scheduler.ts`
 *
 *   import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
 *   import type { ImportJobRepositoryPort } from '../application/ports/import-job-repository.port.js';
 *   import type { ProcessImportJobUseCase } from '../application/use-cases/process-import-job.use-case.js';
 *
 *   @Injectable()
 *   export class ImportJobScheduler implements OnApplicationBootstrap {
 *     private readonly logger = new Logger(ImportJobScheduler.name);
 *     private readonly inFlight = new Set<string>();
 *
 *     constructor(
 *       private readonly processImportJob: Pick<ProcessImportJobUseCase, 'execute'>,
 *       private readonly jobRepository: Pick<ImportJobRepositoryPort, 'findAllRunnable'>,
 *     ) {}
 *
 *     enqueue(jobId: string, userId: string): void {
 *       void this.run(jobId, userId);
 *     }
 *
 *     onApplicationBootstrap(): void {
 *       void this.resumeAll();
 *     }
 *
 *     private async resumeAll(): Promise<void> {
 *       const runnable = await this.jobRepository.findAllRunnable();
 *       for (const job of runnable) {
 *         await this.run(job.id, job.userId); // sequential — one boot sweep at a time
 *       }
 *     }
 *
 *     private async run(jobId: string, userId: string): Promise<void> {
 *       if (this.inFlight.has(jobId)) {
 *         return; // mutex: a run is already in flight for this job
 *       }
 *       this.inFlight.add(jobId);
 *       try {
 *         await this.processImportJob.execute(jobId, userId);
 *       } catch (err) {
 *         // PII-safe: only err.name/err.constructor.name + jobId — NEVER
 *         // err.message/err.stack (mirrors ProcessImportJobUseCase.markUnresolvedUnexpected's
 *         // reasoning: a raw exception message could echo request-payload
 *         // fragments). No FAILED transition here (ADR-0011) — the job is
 *         // left PROCESSING and picked back up by the NEXT boot's resumeAll().
 *         this.logger.error({ jobId, errorName: err instanceof Error ? err.constructor.name : 'UnknownError' });
 *       } finally {
 *         this.inFlight.delete(jobId);
 *       }
 *     }
 *   }
 *
 * DI wiring (`apps/api/src/import/interface/import.module.ts`):
 *   providers: [
 *     ...,
 *     {
 *       provide: ImportJobScheduler,
 *       inject: [ProcessImportJobUseCase, PrismaImportRepository],
 *       useFactory: (processImportJob, repository) => new ImportJobScheduler(processImportJob, repository),
 *     },
 *   ]
 * `ImportController` gains a 4th constructor param (`scheduler: ImportJobScheduler`)
 * — see the updated NOTE header in `import.controller.spec.ts`.
 *
 * Mutex/log-without-PII test approach used below:
 *   - `processImportJob.execute` is a `jest.fn` we control via manually-resolved
 *     "deferred" promises, to freeze execution mid-flight and assert
 *     `enqueue`'s SYNCHRONOUS (fire-and-forget) return before it settles.
 *   - The PII-safety assertion spies on `Logger.prototype.error` (no existing
 *     Logger-in-a-service precedent in this repo — filters use
 *     `new Logger(X.name)` as an instance field, so spying on the PROTOTYPE
 *     method is the only way to intercept it without DI-injecting the logger).
 * ============================================================================
 */

const JOB_ID_A = '018f5e3a-1001-7000-9000-000000000a01';
const JOB_ID_B = '018f5e3a-1002-7000-9000-000000000b02';
const USER_ID_A = 'user-a';
const USER_ID_B = 'user-b';

/** Resolves/rejects on demand from outside the executor — lets tests freeze an in-flight `execute()` call. */
function createDeferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (err: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Flushes pending microtask chains (await execute -> catch/finally -> Set cleanup) between assertions. */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function createScheduler() {
  const processImportJob = {
    execute: jest.fn<ProcessImportJobUseCase['execute']>(() => Promise.resolve()),
  };
  const jobRepository = {
    findAllRunnable: jest.fn<ImportJobRepositoryPort['findAllRunnable']>(() => Promise.resolve([])),
  };

  const scheduler = new ImportJobScheduler(
    processImportJob as unknown as ProcessImportJobUseCase,
    jobRepository as unknown as Pick<ImportJobRepositoryPort, 'findAllRunnable'>,
  );

  return { scheduler, processImportJob, jobRepository };
}

describe('ImportJobScheduler', () => {
  let errorSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  describe('enqueue', () => {
    it('calls processImportJob.execute(jobId, userId) exactly once', async () => {
      const { scheduler, processImportJob } = createScheduler();

      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledTimes(1);
      expect(processImportJob.execute).toHaveBeenCalledWith(JOB_ID_A, USER_ID_A);
    });

    it('returns synchronously (undefined) WITHOUT waiting for execute to settle', () => {
      const { scheduler, processImportJob } = createScheduler();
      const deferred = createDeferred<void>();
      processImportJob.execute.mockReturnValue(deferred.promise);

      const result = scheduler.enqueue(JOB_ID_A, USER_ID_A);

      // A synchronous `void` return — NOT a Promise — proves enqueue does
      // not `await` the processing itself (fire-and-forget per ADR-0011).
      expect(result).toBeUndefined();
      expect(processImportJob.execute).toHaveBeenCalledTimes(1);
      // The promise is still pending; the assertions above already ran, so
      // enqueue genuinely returned control before execute resolved.
    });

    it('does not call execute a second time for the SAME jobId while the first run is still in flight (mutex)', async () => {
      const { scheduler, processImportJob } = createScheduler();
      const deferred = createDeferred<void>();
      processImportJob.execute.mockReturnValueOnce(deferred.promise);

      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledTimes(1);

      deferred.resolve(undefined);
      await flushMicrotasks();
    });

    it('allows a FRESH run for the same jobId once the previous run has resolved (Set cleaned up in finally)', async () => {
      const { scheduler, processImportJob } = createScheduler();
      const deferred = createDeferred<void>();
      processImportJob.execute.mockReturnValueOnce(deferred.promise);

      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      deferred.resolve(undefined);
      await flushMicrotasks();

      processImportJob.execute.mockReturnValueOnce(Promise.resolve());
      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledTimes(2);
    });

    it('queues a second job until the active job finishes', async () => {
      const { scheduler, processImportJob } = createScheduler();
      const deferredA = createDeferred<void>();
      processImportJob.execute.mockImplementation((jobId: string) =>
        jobId === JOB_ID_A ? deferredA.promise : Promise.resolve(),
      );

      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      scheduler.enqueue(JOB_ID_B, USER_ID_B);
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledWith(JOB_ID_A, USER_ID_A);
      expect(processImportJob.execute).toHaveBeenCalledTimes(1);

      deferredA.resolve(undefined);
      await flushMicrotasks();
      expect(processImportJob.execute).toHaveBeenCalledWith(JOB_ID_B, USER_ID_B);
      expect(processImportJob.execute).toHaveBeenCalledTimes(2);
    });

    it('catches a rejection from execute WITHOUT throwing/crashing (no unhandled rejection escapes enqueue)', async () => {
      const { scheduler, processImportJob } = createScheduler();
      processImportJob.execute.mockRejectedValueOnce(new Error('boom'));

      expect(() => scheduler.enqueue(JOB_ID_A, USER_ID_A)).not.toThrow();
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledTimes(1);
    });

    it('logs an error on rejection WITHOUT leaking the raw error message (PII-safety)', async () => {
      const { scheduler, processImportJob } = createScheduler();
      const sensitiveMessage = 'user email leak: wilykv@gmail.com in payload row 42';
      processImportJob.execute.mockRejectedValueOnce(new Error(sensitiveMessage));

      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      await flushMicrotasks();

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const loggedArgs = errorSpy.mock.calls[0] ?? [];
      const loggedSerialized = JSON.stringify(loggedArgs);
      // jobId is safe to log; the raw message text must NEVER appear.
      expect(loggedSerialized).toContain(JOB_ID_A);
      expect(loggedSerialized).not.toContain(sensitiveMessage);
      expect(loggedSerialized).not.toContain('wilykv@gmail.com');
    });

    it('cleans up the mutex Set even after a rejection — a later enqueue of the same jobId relaunches execute', async () => {
      const { scheduler, processImportJob } = createScheduler();
      processImportJob.execute.mockRejectedValueOnce(new Error('boom'));

      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      await flushMicrotasks();
      expect(processImportJob.execute).toHaveBeenCalledTimes(1);

      processImportJob.execute.mockResolvedValueOnce(undefined);
      scheduler.enqueue(JOB_ID_A, USER_ID_A);
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledTimes(2);
    });
  });

  describe('onApplicationBootstrap', () => {
    it('resumes every job returned by findAllRunnable, calling execute with EACH job\'s OWN userId (no cross-user leakage)', async () => {
      const { scheduler, processImportJob, jobRepository } = createScheduler();
      jobRepository.findAllRunnable.mockResolvedValueOnce([
        { id: JOB_ID_A, userId: USER_ID_A },
        { id: JOB_ID_B, userId: USER_ID_B },
      ]);

      scheduler.onApplicationBootstrap();
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledWith(JOB_ID_A, USER_ID_A);
      expect(processImportJob.execute).toHaveBeenCalledWith(JOB_ID_B, USER_ID_B);
      expect(processImportJob.execute).toHaveBeenCalledTimes(2);
    });

    it('returns synchronously (undefined) and does NOT block on the boot sweep — Nest boot is never held up', () => {
      const { scheduler, jobRepository } = createScheduler();
      const deferred = createDeferred<Array<{ id: string; userId: string }>>();
      jobRepository.findAllRunnable.mockReturnValueOnce(deferred.promise);

      const result = scheduler.onApplicationBootstrap();

      expect(result).toBeUndefined();
      deferred.resolve([]);
    });

    it('processes runnable jobs SEQUENTIALLY — the second job is not started until the first has settled', async () => {
      const { scheduler, processImportJob, jobRepository } = createScheduler();
      jobRepository.findAllRunnable.mockResolvedValueOnce([
        { id: JOB_ID_A, userId: USER_ID_A },
        { id: JOB_ID_B, userId: USER_ID_B },
      ]);
      const deferredA = createDeferred<void>();
      processImportJob.execute.mockImplementation((jobId: string) =>
        jobId === JOB_ID_A ? deferredA.promise : Promise.resolve(),
      );

      scheduler.onApplicationBootstrap();
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledWith(JOB_ID_A, USER_ID_A);
      expect(processImportJob.execute).not.toHaveBeenCalledWith(JOB_ID_B, USER_ID_B);

      deferredA.resolve(undefined);
      await flushMicrotasks();

      expect(processImportJob.execute).toHaveBeenCalledWith(JOB_ID_B, USER_ID_B);
      expect(processImportJob.execute).toHaveBeenCalledTimes(2);
    });

    it('does nothing (no execute calls, no error) when findAllRunnable resolves to an empty array', async () => {
      const { scheduler, processImportJob, jobRepository } = createScheduler();
      jobRepository.findAllRunnable.mockResolvedValueOnce([]);

      expect(() => scheduler.onApplicationBootstrap()).not.toThrow();
      await flushMicrotasks();

      expect(processImportJob.execute).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('swallows and logs (no crash) when findAllRunnable rejects — e.g. the DB is unreachable at boot', async () => {
      const { scheduler, processImportJob, jobRepository } = createScheduler();
      jobRepository.findAllRunnable.mockRejectedValueOnce(new Error('DB down at boot'));

      expect(() => scheduler.onApplicationBootstrap()).not.toThrow();
      await flushMicrotasks();

      expect(processImportJob.execute).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();
    });
  });
});

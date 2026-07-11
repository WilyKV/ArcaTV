import { ImportJobNotFoundError, ImportJobProcessingError } from '../../domain/errors.js';
import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import type { ImportRecordRepositoryPort } from '../ports/import-record-repository.port.js';

export interface RetryUnresolvedRecordsDeps {
  jobRepository: Pick<ImportJobRepositoryPort, 'findById' | 'markPending'>;
  recordRepository: Pick<ImportRecordRepositoryPort, 'resetUnresolvedToPending'>;
}

export interface RetryUnresolvedRecordsResult {
  job: ImportJobRecord;
  /** true iff records were reset AND markPending ran. */
  requeued: boolean;
}

/**
 * Feature B (RETENTER): re-queues a terminal job's UNRESOLVED records for
 * re-processing. Isolation via `findById(jobId, userId)` (404,
 * anti-enumeration). A still-live/queued run (PENDING/PROCESSING) is never
 * disturbed — `ImportJobProcessingError` (409). A no-op (0 unresolved rows)
 * is idempotent: nothing is written and `requeued: false` is returned.
 */
export class RetryUnresolvedRecordsUseCase {
  constructor(private readonly deps: RetryUnresolvedRecordsDeps) {}

  async execute(input: { jobId: string; userId: string }): Promise<RetryUnresolvedRecordsResult> {
    const job = await this.deps.jobRepository.findById(input.jobId, input.userId);
    if (job === null) {
      throw new ImportJobNotFoundError();
    }

    if (job.status === 'PENDING' || job.status === 'PROCESSING') {
      throw new ImportJobProcessingError();
    }

    const count = await this.deps.recordRepository.resetUnresolvedToPending(input.jobId);
    if (count === 0) {
      return { job, requeued: false };
    }

    await this.deps.jobRepository.markPending(input.jobId);
    const reloaded = await this.deps.jobRepository.findById(input.jobId, input.userId);
    if (reloaded === null) {
      throw new ImportJobNotFoundError();
    }
    return { job: reloaded, requeued: true };
  }
}

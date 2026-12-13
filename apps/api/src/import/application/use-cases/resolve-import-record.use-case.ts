import { ImportJobNotFoundError } from '../../domain/errors.js';
import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import type { ImportRecordRepositoryPort } from '../ports/import-record-repository.port.js';

const MANUAL_RESOLUTION_NOTE = 'Resolved manually';

export interface ResolveImportRecordDeps {
  jobRepository: Pick<ImportJobRepositoryPort, 'findById' | 'refreshCounters'>;
  recordRepository: Pick<ImportRecordRepositoryPort, 'resolveUnresolvedRecord'>;
}

/**
 * Marks a single UNRESOLVED import record as manually RESOLVED (the user
 * re-added the title by hand via the "search this title" proposal), then
 * refreshes the job's counters so the failures list and unresolved count drop.
 *
 * Isolation (ADR-0009): the job is resolved via `findById(jobId, userId)` first
 * (404 on miss, anti-enumeration), and `resolveUnresolvedRecord` is scoped by
 * BOTH jobId and recordId — an unknown/foreign/already-resolved record affects
 * 0 rows and surfaces as the same uniform 404, never a cross-user write.
 */
export class ResolveImportRecordUseCase {
  constructor(private readonly deps: ResolveImportRecordDeps) {}

  async execute(input: { jobId: string; recordId: string; userId: string }): Promise<ImportJobRecord> {
    const job = await this.deps.jobRepository.findById(input.jobId, input.userId);
    if (job === null) {
      throw new ImportJobNotFoundError();
    }

    const changed = await this.deps.recordRepository.resolveUnresolvedRecord(
      input.jobId,
      input.recordId,
      MANUAL_RESOLUTION_NOTE,
    );
    if (changed === 0) {
      throw new ImportJobNotFoundError();
    }

    await this.deps.jobRepository.refreshCounters(input.jobId);
    const reloaded = await this.deps.jobRepository.findById(input.jobId, input.userId);
    if (reloaded === null) {
      throw new ImportJobNotFoundError();
    }
    return reloaded;
  }
}

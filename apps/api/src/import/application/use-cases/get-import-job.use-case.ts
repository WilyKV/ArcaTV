import { ImportJobNotFoundError } from '../../domain/errors.js';
import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';

export interface GetImportJobDeps {
  jobRepository: Pick<ImportJobRepositoryPort, 'findById'>;
}

/**
 * Read-side use-case (tranche T-b2): fetches a single `ImportJob` scoped to
 * its owner. Isolation is entirely the repository's job
 * (`jobRepository.findById(jobId, userId)`) — from here, "doesn't exist" and
 * "belongs to another user" are indistinguishable, both surfacing as
 * `ImportJobNotFoundError` (anti-enumeration, OWASP A01).
 */
export class GetImportJobUseCase {
  constructor(private readonly deps: GetImportJobDeps) {}

  async execute(jobId: string, userId: string): Promise<ImportJobRecord> {
    const job = await this.deps.jobRepository.findById(jobId, userId);
    if (job === null) {
      throw new ImportJobNotFoundError();
    }
    return job;
  }
}

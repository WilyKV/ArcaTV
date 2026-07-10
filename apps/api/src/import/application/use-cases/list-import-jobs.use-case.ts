import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';

export interface ListImportJobsDeps {
  jobRepository: Pick<ImportJobRepositoryPort, 'findAllByUser'>;
}

/**
 * Read-side use-case (tranche T-b2): thin pass-through to
 * `jobRepository.findAllByUser(userId)` — no filtering/sorting/pagination
 * logic of its own. Isolation is entirely the repository's responsibility.
 */
export class ListImportJobsUseCase {
  constructor(private readonly deps: ListImportJobsDeps) {}

  async execute(userId: string): Promise<ImportJobRecord[]> {
    return this.deps.jobRepository.findAllByUser(userId);
  }
}

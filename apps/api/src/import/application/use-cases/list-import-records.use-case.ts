import { ImportJobNotFoundError } from '../../domain/errors.js';
import type { ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import type {
  ImportRecordRepositoryPort,
  ImportRecordRow,
  ImportRecordStatus,
} from '../ports/import-record-repository.port.js';

export interface ListImportRecordsDeps {
  jobRepository: Pick<ImportJobRepositoryPort, 'findById'>;
  recordRepository: Pick<ImportRecordRepositoryPort, 'findByJobAndStatus'>;
}

export interface ListImportRecordsInput {
  jobId: string;
  userId: string;
  status: ImportRecordStatus;
  afterId?: string;
  take: number;
}

export interface ListImportRecordItem {
  id: string;
  rowNumber: number | null;
  resolutionNote: string | null;
  fileTag: string;
}

export interface ListImportRecordsResult {
  items: ListImportRecordItem[];
  nextCursor: string | null;
}

/**
 * Feature B (VOIR): paginated read of one job's records in a user-actionable
 * status (UNRESOLVED | IGNORED). Isolation is the ONLY gate here —
 * `jobRepository.findById(jobId, userId)` first, `ImportJobNotFoundError`
 * (404, anti-enumeration, ADR-0009) when it returns null; the record
 * repository is then scoped by `jobId` alone (same contract as
 * `ProcessImportJobUseCase`).
 */
export class ListImportRecordsUseCase {
  constructor(private readonly deps: ListImportRecordsDeps) {}

  async execute(input: ListImportRecordsInput): Promise<ListImportRecordsResult> {
    const job = await this.deps.jobRepository.findById(input.jobId, input.userId);
    if (job === null) {
      throw new ImportJobNotFoundError();
    }

    const options =
      input.afterId === undefined ? { take: input.take } : { afterId: input.afterId, take: input.take };
    const rows = await this.deps.recordRepository.findByJobAndStatus(input.jobId, input.status, options);

    const items = rows.map((row) => ({
      id: row.id,
      rowNumber: row.rowNumber,
      resolutionNote: row.resolutionNote,
      fileTag: extractFileTag(row),
    }));

    const nextCursor =
      items.length === input.take ? (items[items.length - 1]?.id ?? null) : null;

    return { items, nextCursor };
  }
}

/**
 * Reads `fileTag` out of the record's `rawPayload.fileTag`, falling back to ''
 * when `rawPayload` is not an object or `fileTag` is not a string — a
 * malformed payload is a data-quality artefact, never a 500.
 */
function extractFileTag(row: ImportRecordRow): string {
  const payload = row.rawPayload;
  if (typeof payload === 'object' && payload !== null && 'fileTag' in payload) {
    const { fileTag } = payload;
    if (typeof fileTag === 'string') {
      return fileTag;
    }
  }
  return '';
}

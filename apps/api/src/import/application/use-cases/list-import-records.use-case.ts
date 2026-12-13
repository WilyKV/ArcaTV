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
  title: string | null;
  mediaType: 'show' | 'movie' | null;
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

    const items = rows.map((row) => {
      const { title, mediaType } = extractTitleAndType(row);
      return {
        id: row.id,
        rowNumber: row.rowNumber,
        resolutionNote: row.resolutionNote,
        fileTag: extractFileTag(row),
        title,
        mediaType,
      };
    });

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

/**
 * The raw CSV column that holds the title, in priority order, paired with the
 * media type it implies. TV Time's export names differ per file (series vs
 * movie vs favorite-show vs list), so we probe known columns rather than
 * coupling to fileTag constants — the first non-empty match wins.
 */
const TITLE_COLUMNS: ReadonlyArray<{ key: string; mediaType: 'show' | 'movie' | null }> = [
  { key: 'series_name', mediaType: 'show' },
  { key: 'tv_show_name', mediaType: 'show' },
  { key: 'show_name', mediaType: 'show' },
  { key: 'movie_name', mediaType: 'movie' },
  { key: 'movie_title', mediaType: 'movie' },
  { key: 'name', mediaType: null },
  { key: 'title', mediaType: null },
];

/**
 * Reads a human-readable title (and a show/movie hint) out of the record's
 * `rawPayload.columns`. Returns nulls when the payload is malformed or no
 * known title column carries a value — a data-quality artefact, never a 500.
 */
function extractTitleAndType(row: ImportRecordRow): { title: string | null; mediaType: 'show' | 'movie' | null } {
  const payload = row.rawPayload;
  if (typeof payload !== 'object' || payload === null || !('columns' in payload)) {
    return { title: null, mediaType: null };
  }
  const { columns } = payload;
  if (typeof columns !== 'object' || columns === null) {
    return { title: null, mediaType: null };
  }
  const record = columns as Record<string, unknown>;
  for (const { key, mediaType } of TITLE_COLUMNS) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') {
      return { title: value.trim(), mediaType };
    }
  }
  return { title: null, mediaType: null };
}

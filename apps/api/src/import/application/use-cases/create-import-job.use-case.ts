import { detectSourceFormat } from '../../domain/parsing/source-format.js';
import type { ArchiveReaderPort } from '../ports/archive-reader.port.js';
import type { FileHasherPort } from '../ports/file-hasher.port.js';
import type { ImportJobRecord, ImportJobRepositoryPort } from '../ports/import-job-repository.port.js';
import type { ImportRecordRepositoryPort } from '../ports/import-record-repository.port.js';

export interface CreateImportJobDeps {
  fileHasher: FileHasherPort;
  archiveReader: ArchiveReaderPort;
  jobRepository: Pick<ImportJobRepositoryPort, 'findByChecksum' | 'create'>;
  recordRepository: Pick<ImportRecordRepositoryPort, 'createManyRaw'>;
}

export interface CreateImportJobInput {
  userId: string;
  fileName: string;
  fileBuffer: Buffer;
}

/**
 * First step of Module M1's GDPR import pipeline (tranche T-b core): turns
 * an already-readable archive into a persisted `ImportJob` + its raw
 * `ImportRecord` rows, idempotent by SHA-256 file checksum
 * (`@@unique([userId, fileChecksum])`). Re-uploading the exact same file is
 * a true no-op — the existing job (in ANY status) is returned as-is, and
 * the archive is never even read a second time.
 */
export class CreateImportJobUseCase {
  constructor(private readonly deps: CreateImportJobDeps) {}

  async execute(input: CreateImportJobInput): Promise<ImportJobRecord> {
    const checksum = this.deps.fileHasher.sha256(input.fileBuffer);
    const existing = await this.deps.jobRepository.findByChecksum(input.userId, checksum);
    if (existing !== null) {
      return existing;
    }
    return this.createFromArchive(input, checksum);
  }

  private async createFromArchive(input: CreateImportJobInput, checksum: string): Promise<ImportJobRecord> {
    const sourceFormat = detectSourceFormat(this.deps.archiveReader.entryNames(input.fileBuffer));
    const rows = await this.deps.archiveReader.readRelevantRows(input.fileBuffer);
    const job = await this.deps.jobRepository.create({
      userId: input.userId,
      status: 'PENDING',
      sourceFormat,
      fileName: input.fileName,
      fileChecksum: checksum,
      totalRecords: rows.length,
    });
    await this.deps.recordRepository.createManyRaw(
      job.id,
      rows.map((row) => ({
        rowNumber: row.rowNumber,
        rawPayload: { fileTag: row.fileTag, columns: row.columns },
      })),
    );
    return job;
  }
}

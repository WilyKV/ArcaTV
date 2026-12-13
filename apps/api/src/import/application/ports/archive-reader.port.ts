/**
 * One source row read out of a GDPR export archive — `fileTag` identifies
 * which source file the row came from (e.g. `tracking-v2`), `rowNumber` is
 * its 1-based position within that file, and `columns` is the raw,
 * unparsed CSV row (header name -> cell value).
 */
export interface ArchiveRow {
  fileTag: string;
  rowNumber: number;
  columns: Record<string, string>;
}

/**
 * Read-side port over an already-uploaded GDPR export archive. `entryNames`
 * feeds `detectSourceFormat` (domain/parsing/source-format.ts);
 * `readRelevantRows` extracts every row `CreateImportJobUseCase` needs to
 * persist as raw `ImportRecord`s. STATELESS (tranche T-b2 design decision):
 * both methods take the archive's raw bytes as an explicit `zip: Buffer`
 * argument instead of the reader holding a buffer as instance state — see
 * `ZipArchiveReader` (infrastructure/zip-archive.reader.ts), the real
 * implementation wired in tranche T-b2.
 */
export interface ArchiveReaderPort {
  entryNames(zip: Buffer): string[];
  readRelevantRows(zip: Buffer): Promise<ArchiveRow[]>;
}

/** DI token for `ArchiveReaderPort` (an interface, erased at runtime). */
export const ARCHIVE_READER = Symbol('ARCHIVE_READER');

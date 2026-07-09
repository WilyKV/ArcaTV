/**
 * Pure domain policy — no filesystem access. It only ever sees the list of
 * file names found inside an already-extracted GDPR export archive and
 * decides which generation of TV Time's export schema it's dealing with
 * (docs/import-schema.md §1: `tracking-prod-records-v2.csv` is the current,
 * polymorphic, primary source; `tracking-prod-records.csv` alone is the
 * legacy, movie-only format).
 *
 * Windows produces a `*.csv:Zone.Identifier` companion file for every
 * extracted CSV ("mark of the web" metadata) — matching file names exactly
 * naturally ignores these without any special-casing.
 */
export type SourceFormat = 'v2-consolidated' | 'legacy' | 'unknown';

/**
 * Exported so other production modules (e.g. `ProcessImportJobUseCase`,
 * dispatching on an `ImportRecord.rawPayload.fileTag`) share this single
 * literal instead of re-declaring it — see `zip-archive.reader.ts`'s own
 * whitelist for the other copy this project still tolerates.
 */
export const V2_CONSOLIDATED_FILE_NAME = 'tracking-prod-records-v2.csv';
const LEGACY_FILE_NAME = 'tracking-prod-records.csv';

/** Detects which TV Time GDPR export schema generation a file set matches. */
export function detectSourceFormat(fileNames: string[]): SourceFormat {
  if (fileNames.includes(V2_CONSOLIDATED_FILE_NAME)) {
    return 'v2-consolidated';
  }
  if (fileNames.includes(LEGACY_FILE_NAME)) {
    return 'legacy';
  }
  return 'unknown';
}

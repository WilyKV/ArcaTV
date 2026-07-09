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
/**
 * Exported for the same reason as `V2_CONSOLIDATED_FILE_NAME`: T-d4's
 * `ProcessImportJobUseCase` dispatches on this exact literal to route
 * `tracking-prod-records.csv` rows to `parseMovieRow` instead of
 * re-declaring the string a fourth time.
 */
export const LEGACY_FILE_NAME = 'tracking-prod-records.csv';
/**
 * Exported alongside `V2_CONSOLIDATED_FILE_NAME`/`LEGACY_FILE_NAME` so
 * `ProcessImportJobUseCase` (T-d4) can dispatch `user_tv_show_data.csv` rows
 * to `parseUserTvShowDataRow` without re-declaring the literal a fourth time
 * (it already appears in this file and in `zip-archive.reader.ts`'s
 * whitelist).
 */
export const USER_TV_SHOW_DATA_FILE_NAME = 'user_tv_show_data.csv';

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

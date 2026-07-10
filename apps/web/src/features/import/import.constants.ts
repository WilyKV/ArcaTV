import type { ImportStatus } from '@bingelog/shared';

/**
 * Maximum size (in bytes) accepted for a TV Time GDPR export upload.
 *
 * NOTE: this is a *mirror* of the backend's authoritative limit in
 * apps/api/src/import/interface/import-limits.constants.ts. Keep the two in
 * sync; the API stays the source of truth (it enforces the 413), this front
 * copy only lets the UI reject oversize files early and show a friendly
 * message before wasting an upload round-trip.
 */
export const MAX_IMPORT_FILE_SIZE_BYTES = 50 * 1024 * 1024;

/**
 * Polling cadence used by useImportJob()'s refetchInterval while a job is
 * still active.
 */
export const IMPORT_POLL_INTERVAL_MS = 1500;

/**
 * Terminal statuses: an import job that has reached one of these will not
 * change further, so polling can stop.
 */
export function isImportTerminal(status: ImportStatus): boolean {
  return status === 'COMPLETED' || status === 'COMPLETED_WITH_ERRORS' || status === 'FAILED';
}

/**
 * Matches a filename ending in a real `.zip` extension, case-insensitively.
 * Rejects `.rar`, disguised doubled extensions like `.zip.exe`, and names
 * that merely contain "zip" without the extension.
 */
export const ZIP_EXTENSION_PATTERN = /\.zip$/i;

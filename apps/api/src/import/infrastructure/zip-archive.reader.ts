import { Injectable } from '@nestjs/common';
import { unzipSync, type UnzipFileInfo, type Unzipped } from 'fflate';

import { parseCsv } from '../domain/parsing/csv.reader.js';
import type { ArchiveReaderPort, ArchiveRow } from '../application/ports/archive-reader.port.js';
import { ImportArchiveTooLargeError, ImportArchiveUnreadableError } from '../domain/errors.js';
import { MAX_DECOMPRESSED_BYTES, MAX_IMPORT_ROWS } from './zip-archive.constants.js';

/**
 * Exact, flat filenames `readRelevantRows` will ever parse (docs/import-schema.md).
 * Every other entry (non-whitelisted CSV, non-CSV, Zone.Identifier, directory,
 * zip-slip path) is ignored and never read.
 */
const RELEVANT_FILE_NAMES = new Set([
  'tracking-prod-records-v2.csv',
  'tracking-prod-records.csv',
  'user_tv_show_data.csv',
  'followed_tv_show.csv',
  'ratings-3-prod-episode_votes.csv',
  'ratings-live-votes.csv',
  'lists-prod-lists.csv',
  'show_seen_episode_latest.csv',
  'followed_tv_show_source.csv',
]);

const ZONE_IDENTIFIER_SUFFIX = ':Zone.Identifier';
/** Any backslash: POSIX entries in this export format are always flat,
 * forward-slash-at-most names, so a backslash can only mean a Windows-style
 * zip-slip attempt (`..\`, `C:\...`, `\\server\...`) — reject it outright. */
const WINDOWS_BACKSLASH_PATTERN = /\\/;

/** True for a safe, flat entry name: no directory marker, no zip-slip path. */
function isSafeEntryName(name: string): boolean {
  if (name.endsWith('/') || name.endsWith(ZONE_IDENTIFIER_SUFFIX)) {
    return false;
  }
  if (name.startsWith('/') || WINDOWS_BACKSLASH_PATTERN.test(name)) {
    return false;
  }
  return !name.split('/').includes('..');
}

/**
 * Real, in-memory-buffer-backed implementation of `ArchiveReaderPort`
 * (tranche T-b2), backed by `fflate`'s synchronous `unzipSync`. Stateless —
 * every call takes the archive's raw bytes explicitly, never held as
 * instance state (see the port's own doc comment for why).
 *
 * Hardened (T-b2 NO-GO fix) against:
 *  - zip bombs: `maxDecompressedBytes` caps the CUMULATIVE decompressed size
 *    across every entry, enforced via fflate's `filter` option — an entry
 *    that would push the running total over the cap is never inflated at
 *    all (the filter throws before `unzipSync` materializes it).
 *  - corrupted/non-ZIP payloads: any failure to parse `zip` as a valid ZIP
 *    surfaces as `ImportArchiveUnreadableError`, never a raw fflate `Error`.
 */
@Injectable()
export class ZipArchiveReader implements ArchiveReaderPort {
  constructor(
    private readonly maxDecompressedBytes: number = MAX_DECOMPRESSED_BYTES,
    private readonly maxRows: number = MAX_IMPORT_ROWS,
  ) {}

  entryNames(zip: Buffer): string[] {
    const entries = this.unzipSafely(zip, isSafeEntryName);
    return Object.keys(entries);
  }

  readRelevantRows(zip: Buffer): Promise<ArchiveRow[]> {
    try {
      const entries = this.unzipSafely(zip, (name) => isSafeEntryName(name) && RELEVANT_FILE_NAMES.has(name));
      const rows: ArchiveRow[] = [];

      for (const [name, data] of Object.entries(entries)) {
        const content = Buffer.from(data).toString('utf8');
        const parsed = parseCsv(content);
        parsed.rows.forEach((row) => {
          rows.push({ fileTag: name, rowNumber: row.rowNumber, columns: row.columns });
        });
      }

      if (rows.length > this.maxRows) {
        throw new ImportArchiveTooLargeError();
      }

      return Promise.resolve(rows);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Decompresses only the entries `shouldInclude` accepts, capping the
   * CUMULATIVE decompressed size (`UnzipFileInfo.originalSize`) at
   * `maxDecompressedBytes` — the check happens INSIDE fflate's `filter`
   * callback, i.e. before the entry is inflated, so an oversized archive
   * never gets fully materialized in memory. Any failure to parse `zip` as a
   * valid ZIP (garbage bytes, truncation, ...) is normalized to
   * `ImportArchiveUnreadableError`; `ImportArchiveTooLargeError` raised by
   * the filter itself is rethrown as-is, never masked.
   */
  private unzipSafely(zip: Buffer, shouldInclude: (name: string) => boolean): Unzipped {
    let decompressedTotal = 0;

    try {
      return unzipSync(zip, {
        filter: (file: UnzipFileInfo) => {
          if (!shouldInclude(file.name)) {
            return false;
          }
          decompressedTotal += file.originalSize;
          if (decompressedTotal > this.maxDecompressedBytes) {
            throw new ImportArchiveTooLargeError();
          }
          return true;
        },
      });
    } catch (error) {
      if (error instanceof ImportArchiveTooLargeError) {
        throw error;
      }
      throw new ImportArchiveUnreadableError();
    }
  }
}

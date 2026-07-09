import { describe, expect, it } from '@jest/globals';

import type { ArchiveReaderPort, ArchiveRow } from '../application/ports/archive-reader.port.js';
import { buildEmptyZipBuffer, buildZipBuffer } from '../../../test/fixtures/import/build-test-zip.js';
import { ImportArchiveTooLargeError, ImportArchiveUnreadableError } from '../domain/errors.js';
import { MAX_DECOMPRESSED_BYTES } from './zip-archive.constants.js';
import { ZipArchiveReader } from './zip-archive.reader.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-b2 (real ZIP reader)
 * ============================================================================
 * `ZipArchiveReader` is the real, in-memory-buffer-backed implementation of
 * `ArchiveReaderPort` (see the T-b2 design decision that changed the port to
 * be STATELESS and take the archive buffer as an explicit argument on every
 * call — `entryNames(zip: Buffer): string[]` /
 * `readRelevantRows(zip: Buffer): Promise<ArchiveRow[]>` — instead of holding
 * the buffer as constructor/instance state):
 *
 *   // apps/api/src/import/infrastructure/zip-archive.reader.ts
 *   export class ZipArchiveReader implements ArchiveReaderPort {
 *     entryNames(zip: Buffer): string[];
 *     readRelevantRows(zip: Buffer): Promise<ArchiveRow[]>;
 *   }
 *
 * Pick any ZIP-reading library you like for the real implementation (none is
 * currently a dependency of apps/api — suggestion: `yauzl` (streaming,
 * battle-tested, no native bindings) or `fflate` (pure JS, tiny, has a
 * synchronous `unzipSync` that's very easy to wrap for this exact
 * buffer-in/buffer-out shape). This spec builds its own fixture archives with
 * a tiny hand-rolled STORED-only ZIP writer
 * (apps/api/test/fixtures/import/build-test-zip.ts) so it never depends on
 * whichever library you pick — any conformant ZIP reader must be able to
 * read what that writer produces.
 *
 * Behavior pinned down by this spec:
 *   - `entryNames(zip)` lists every entry name EXCEPT directory entries and
 *     `*.csv:Zone.Identifier` companion files (Windows "mark of the web"
 *     metadata — see domain/parsing/source-format.ts's own doc comment) —
 *     and EXCEPT any entry whose name is an absolute path or contains a `..`
 *     path segment (zip-slip defense-in-depth: such an entry must never even
 *     be surfaced to `detectSourceFormat`, let alone read).
 *   - `readRelevantRows(zip)` parses (via `parseCsv`,
 *     domain/parsing/csv.reader.ts) ONLY the whitelisted, exact, flat
 *     filenames:
 *       tracking-prod-records-v2.csv, tracking-prod-records.csv,
 *       user_tv_show_data.csv, followed_tv_show.csv,
 *       ratings-3-prod-episode_votes.csv, ratings-live-votes.csv,
 *       lists-prod-lists.csv, show_seen_episode_latest.csv,
 *       followed_tv_show_source.csv
 *     — every other entry (non-whitelisted CSV, non-CSV, Zone.Identifier,
 *     directory, zip-slip path) is ignored and NEVER read/parsed.
 *   - Each emitted `ArchiveRow.fileTag` is the exact whitelisted entry name
 *     the row came from (e.g. `'tracking-prod-records-v2.csv'`) — a stable,
 *     literal "logical name" for the source file, not the CSV's own header
 *     or an invented alias.
 *   - `ArchiveRow.rowNumber` is the row's 1-based position WITHIN ITS OWN
 *     FILE (mirrors `parseCsv`'s own `rowNumber` — restarts at 1 for every
 *     new whitelisted file, never a global running count across files).
 *   - An empty archive (zero entries) yields `entryNames` === [] and
 *     `readRelevantRows` === [].
 *
 * ADDENDUM (T-b2 NO-GO hardening — security + code review follow-up): three
 * further describe blocks below this original spec add Red-phase coverage
 * for the review findings — see each block's own NOTE comment for exact
 * production signatures:
 *   - Windows zip-slip variants (backslash "..\", "C:\...", "\\server\...")
 *     mirrored into the existing `entryNames`/`readRelevantRows` blocks.
 *   - a cumulative decompressed-size cap (zip-bomb protection) —
 *     `decompressed-size cap (zip-bomb protection)` block.
 *   - corrupted/unreadable archives never leaking a raw fflate `Error` —
 *     `corrupted / unreadable archive` block.
 * ============================================================================
 */

const V2_CSV_NAME = 'tracking-prod-records-v2.csv';
const LEGACY_CSV_NAME = 'tracking-prod-records.csv';
const FOLLOWED_SHOW_CSV_NAME = 'followed_tv_show.csv';

function reader(): ArchiveReaderPort {
  return new ZipArchiveReader();
}

describe('ZipArchiveReader', () => {
  describe('entryNames', () => {
    it('lists every non-directory entry name found in the archive', () => {
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: 'key,value\na,1\n' },
        { name: 'some-other-export.csv', content: 'x,y\n1,2\n' },
      ]);

      const names = reader().entryNames(zip);

      expect(names.sort()).toEqual([V2_CSV_NAME, 'some-other-export.csv'].sort());
    });

    it('excludes directory entries (names ending with "/")', () => {
      const zip = buildZipBuffer([
        { name: 'tvtime-export/' },
        { name: V2_CSV_NAME, content: 'key,value\na,1\n' },
      ]);

      const names = reader().entryNames(zip);

      expect(names).not.toContain('tvtime-export/');
      expect(names).toContain(V2_CSV_NAME);
    });

    it('excludes Windows "*.csv:Zone.Identifier" companion entries', () => {
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: 'key,value\na,1\n' },
        { name: `${V2_CSV_NAME}:Zone.Identifier`, content: '[ZoneTransfer]\nZoneId=3\n' },
      ]);

      const names = reader().entryNames(zip);

      expect(names).toEqual([V2_CSV_NAME]);
    });

    it('excludes zip-slip entries (a ".." path segment), never surfacing them at all', () => {
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: 'key,value\na,1\n' },
        { name: '../evil.txt', content: 'malicious payload' },
        { name: '../../etc/passwd', content: 'malicious payload' },
      ]);

      const names = reader().entryNames(zip);

      expect(names).toEqual([V2_CSV_NAME]);
    });

    it('excludes absolute-path entries', () => {
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: 'key,value\na,1\n' },
        { name: '/etc/passwd', content: 'malicious payload' },
      ]);

      const names = reader().entryNames(zip);

      expect(names).toEqual([V2_CSV_NAME]);
    });

    /**
     * ==========================================================================
     * NOTE FOR THE GREEN-PHASE DEVELOPER — Windows zip-slip hardening (T-b2 NO-GO fix)
     * ==========================================================================
     * `isSafeEntryName` (zip-archive.reader.ts) currently only rejects POSIX
     * `..` path segments (split on `/`) and a leading `/`. A ZIP entry name is
     * an attacker-controlled string and is NOT guaranteed to use `/` as its
     * separator — a backslash-based `..\` segment, a Windows drive-absolute
     * path (`C:\...`), or a UNC path (`\\server\share\...`) must be rejected
     * exactly like their POSIX equivalents, since a naive `path.join`/`path
     * .resolve` on a machine that honors backslashes (or a library that
     * normalizes them) would otherwise escape the extraction directory the
     * same way `../evil.txt` does. Extend `isSafeEntryName` to also reject:
     *   - any entry whose name contains a `\` (backslash) — covers both
     *     `..\` traversal and being a component separator at all (the export
     *     format's real entries are always flat, extension-only names with
     *     forward slashes at most, so rejecting any backslash outright is
     *     the simplest correct fix, not just special-casing `..\`), and
     *   - any entry matching an absolute Windows path (`^[A-Za-z]:\\` drive
     *     letter, or `^\\\\` UNC prefix) — subsumed by the backslash check
     *     above once backslashes are rejected outright.
     * ==========================================================================
     */
    it('excludes zip-slip entries using a Windows-style backslash ".." segment', () => {
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: 'key,value\na,1\n' },
        { name: '..\\evil.txt', content: 'malicious payload' },
        { name: 'subdir\\..\\..\\evil.txt', content: 'malicious payload' },
      ]);

      const names = reader().entryNames(zip);

      expect(names).toEqual([V2_CSV_NAME]);
    });

    it('excludes absolute Windows-drive-path entries (e.g. "C:\\...")', () => {
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: 'key,value\na,1\n' },
        { name: 'C:\\Windows\\System32\\evil.dll', content: 'malicious payload' },
      ]);

      const names = reader().entryNames(zip);

      expect(names).toEqual([V2_CSV_NAME]);
    });

    it('excludes UNC-path entries (e.g. "\\\\server\\share\\...")', () => {
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: 'key,value\na,1\n' },
        { name: '\\\\server\\share\\evil.txt', content: 'malicious payload' },
      ]);

      const names = reader().entryNames(zip);

      expect(names).toEqual([V2_CSV_NAME]);
    });

    it('returns an empty array for an archive with zero entries', () => {
      const names = reader().entryNames(buildEmptyZipBuffer());

      expect(names).toEqual([]);
    });
  });

  describe('readRelevantRows', () => {
    it('parses ONLY whitelisted CSV files, tagging each row with the exact whitelisted file name and a per-file 1-based rowNumber', async () => {
      const zip = buildZipBuffer([
        {
          name: V2_CSV_NAME,
          content: ['key,show_id', 'watch-episode-1,100', 'watch-episode-2,101'].join('\n') + '\n',
        },
        {
          name: FOLLOWED_SHOW_CSV_NAME,
          content: ['show_id,name', '200,Fargo'].join('\n') + '\n',
        },
      ]);

      const rows = await reader().readRelevantRows(zip);

      const v2Rows = rows.filter((row) => row.fileTag === V2_CSV_NAME);
      const followedRows = rows.filter((row) => row.fileTag === FOLLOWED_SHOW_CSV_NAME);

      const expectedV2Rows: ArchiveRow[] = [
        { fileTag: V2_CSV_NAME, rowNumber: 1, columns: { key: 'watch-episode-1', show_id: '100' } },
        { fileTag: V2_CSV_NAME, rowNumber: 2, columns: { key: 'watch-episode-2', show_id: '101' } },
      ];
      const expectedFollowedRows: ArchiveRow[] = [
        { fileTag: FOLLOWED_SHOW_CSV_NAME, rowNumber: 1, columns: { show_id: '200', name: 'Fargo' } },
      ];

      expect(v2Rows).toEqual(expectedV2Rows);
      expect(followedRows).toEqual(expectedFollowedRows);
      expect(rows).toHaveLength(3);
    });

    it('never reads a non-whitelisted CSV file, even one with an unrelated but plausible-looking name', async () => {
      const zip = buildZipBuffer([
        { name: 'some-other-export.csv', content: 'a,b\n1,2\n' },
      ]);

      const rows = await reader().readRelevantRows(zip);

      expect(rows).toEqual([]);
    });

    it('never reads a "*.csv:Zone.Identifier" companion file, even for a whitelisted base name', async () => {
      const zip = buildZipBuffer([
        { name: `${V2_CSV_NAME}:Zone.Identifier`, content: '[ZoneTransfer]\nZoneId=3\n' },
      ]);

      const rows = await reader().readRelevantRows(zip);

      expect(rows).toEqual([]);
    });

    it('never reads a zip-slip entry even when it is disguised with a whitelisted base name', async () => {
      const zip = buildZipBuffer([
        { name: `../${V2_CSV_NAME}`, content: 'key,value\nmalicious,1\n' },
      ]);

      const rows = await reader().readRelevantRows(zip);

      expect(rows).toEqual([]);
    });

    // See the "NOTE FOR THE GREEN-PHASE DEVELOPER — Windows zip-slip hardening"
    // comment in the `entryNames` describe block above for the exact
    // `isSafeEntryName` extension these three tests require.
    it('never reads a zip-slip entry disguised with a Windows-style backslash ".." segment, even with a whitelisted base name', async () => {
      const zip = buildZipBuffer([
        { name: `..\\${V2_CSV_NAME}`, content: 'key,value\nmalicious,1\n' },
      ]);

      const rows = await reader().readRelevantRows(zip);

      expect(rows).toEqual([]);
    });

    it('never reads an entry disguised as an absolute Windows-drive path, even with a whitelisted base name', async () => {
      const zip = buildZipBuffer([
        { name: `C:\\${V2_CSV_NAME}`, content: 'key,value\nmalicious,1\n' },
      ]);

      const rows = await reader().readRelevantRows(zip);

      expect(rows).toEqual([]);
    });

    it('never reads an entry disguised as a UNC path, even with a whitelisted base name', async () => {
      const zip = buildZipBuffer([
        { name: `\\\\server\\share\\${V2_CSV_NAME}`, content: 'key,value\nmalicious,1\n' },
      ]);

      const rows = await reader().readRelevantRows(zip);

      expect(rows).toEqual([]);
    });

    it('correctly parses a quoted field containing an embedded comma (real CSV wiring, not a hand-rolled split)', async () => {
      const zip = buildZipBuffer([
        {
          name: LEGACY_CSV_NAME,
          content: ['key,title', 'movie-1,"Fast & Furious, Part 2"'].join('\n') + '\n',
        },
      ]);

      const rows = await reader().readRelevantRows(zip);

      const expectedRows: ArchiveRow[] = [
        { fileTag: LEGACY_CSV_NAME, rowNumber: 1, columns: { key: 'movie-1', title: 'Fast & Furious, Part 2' } },
      ];
      expect(rows).toEqual(expectedRows);
    });

    it('returns an empty array for an archive containing only non-relevant entries', async () => {
      const zip = buildZipBuffer([
        { name: 'readme.txt', content: 'hello' },
        { name: 'tvtime-export/' },
      ]);

      const rows = await reader().readRelevantRows(zip);

      expect(rows).toEqual([]);
    });

    it('returns an empty array for an archive with zero entries', async () => {
      const rows = await reader().readRelevantRows(buildEmptyZipBuffer());

      expect(rows).toEqual([]);
    });
  });

  describe('decompressed-size cap (zip-bomb protection)', () => {
    /**
     * ==========================================================================
     * NOTE FOR THE GREEN-PHASE DEVELOPER — zip-bomb hardening (T-b2 NO-GO fix)
     * ==========================================================================
     * New production symbols this block requires:
     *
     *   // apps/api/src/import/infrastructure/zip-archive.constants.ts (NEW FILE)
     *   export const MAX_DECOMPRESSED_BYTES = 500 * 1024 * 1024; // 500 MiB,
     *     cumulative across every entry in the archive — generous for a real
     *     TV Time GDPR export (a few MB of CSV in practice) while bounding
     *     worst-case memory use. The exact number is a judgment call for the
     *     Green-phase developer; the important part is that it is a single,
     *     named, exported constant this spec (and any future caller) can
     *     reference.
     *
     *   // apps/api/src/import/infrastructure/zip-archive.reader.ts
     *   export class ZipArchiveReader implements ArchiveReaderPort {
     *     constructor(maxDecompressedBytes: number = MAX_DECOMPRESSED_BYTES);
     *     ...
     *   }
     *
     * `ZipArchiveReader` must refuse to fully materialize an archive whose
     * entries' TOTAL decompressed size exceeds `maxDecompressedBytes`,
     * throwing `ImportArchiveTooLargeError` (apps/api/src/import/domain/
     * errors.ts — new error, code `IMPORT_ARCHIVE_TOO_LARGE`, no-argument
     * constructor, same shape/anti-enumeration precedent as
     * `ImportJobNotFoundError`) from BOTH `entryNames` and
     * `readRelevantRows` (both currently call fflate's `unzipSync`
     * unconditionally, which decompresses every entry into memory up front —
     * the guard belongs wherever that full-materialization call happens,
     * ideally using fflate's `unzip`/`unzipSync` `filter` option, or a first
     * pass over the ZIP's own central-directory-declared sizes, so the cap is
     * enforced BEFORE the bytes are actually inflated into memory rather than
     * only checked after the fact on the resulting buffers).
     *
     * The constructor's default argument keeps every EXISTING test in this
     * file (`new ZipArchiveReader()`, including the `ArchiveReaderPort`
     * conformance check below) passing unmodified. The tests in this block
     * inject a small `maxDecompressedBytes` explicitly so the fixture
     * archives stay tiny and fast — they exercise the CAPPING LOGIC itself,
     * not the specific production-sized `MAX_DECOMPRESSED_BYTES` value
     * (only sanity-checked below, not exercised end-to-end with a
     * multi-hundred-MB fixture).
     * ==========================================================================
     */

    const TINY_CAP_BYTES = 100;

    it('sanity: MAX_DECOMPRESSED_BYTES is a reasonably large, positive cap (production default)', () => {
      expect(MAX_DECOMPRESSED_BYTES).toBeGreaterThan(10 * 1024 * 1024);
    });

    it('entryNames throws ImportArchiveTooLargeError when a single entry exceeds the injected cap', () => {
      const cappedReader = new ZipArchiveReader(TINY_CAP_BYTES);
      const zip = buildZipBuffer([{ name: V2_CSV_NAME, content: 'a'.repeat(TINY_CAP_BYTES + 1) }]);

      expect(() => cappedReader.entryNames(zip)).toThrow(ImportArchiveTooLargeError);
    });

    it('readRelevantRows throws ImportArchiveTooLargeError when a single entry exceeds the injected cap', async () => {
      const cappedReader = new ZipArchiveReader(TINY_CAP_BYTES);
      const zip = buildZipBuffer([{ name: V2_CSV_NAME, content: 'a'.repeat(TINY_CAP_BYTES + 1) }]);

      await expect(cappedReader.readRelevantRows(zip)).rejects.toThrow(ImportArchiveTooLargeError);
    });

    it('throws ImportArchiveTooLargeError when no SINGLE entry exceeds the cap but the CUMULATIVE decompressed size across entries does', () => {
      const cappedReader = new ZipArchiveReader(TINY_CAP_BYTES);
      const halfCapContent = 'a'.repeat(Math.floor(TINY_CAP_BYTES / 2) + 10);
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: halfCapContent },
        { name: FOLLOWED_SHOW_CSV_NAME, content: halfCapContent },
      ]);

      expect(() => cappedReader.entryNames(zip)).toThrow(ImportArchiveTooLargeError);
    });

    it('does NOT throw for an archive whose total decompressed size stays under the injected cap (non-regression)', async () => {
      const cappedReader = new ZipArchiveReader(TINY_CAP_BYTES);
      const zip = buildZipBuffer([{ name: V2_CSV_NAME, content: 'key,value\na,1\n' }]);

      expect(() => cappedReader.entryNames(zip)).not.toThrow();
      await expect(cappedReader.readRelevantRows(zip)).resolves.toEqual(expect.any(Array));
    });

    it('the default (unconfigured) reader keeps working for an ordinary, small fixture archive, well under the real MAX_DECOMPRESSED_BYTES cap (non-regression)', async () => {
      const zip = buildZipBuffer([
        { name: V2_CSV_NAME, content: ['key,show_id', 'watch-episode-1,100'].join('\n') + '\n' },
      ]);

      expect(() => reader().entryNames(zip)).not.toThrow();
      await expect(reader().readRelevantRows(zip)).resolves.toEqual(expect.any(Array));
    });
  });

  describe('corrupted / unreadable archive', () => {
    /**
     * ==========================================================================
     * NOTE FOR THE GREEN-PHASE DEVELOPER — corrupted-archive hardening (T-b2 NO-GO fix)
     * ==========================================================================
     * `entryNames`/`readRelevantRows` must never let a raw error thrown by
     * fflate's `unzipSync` (or whichever library backs the final
     * implementation) escape to the caller as a generic `Error`. Wrap the
     * unzip call in try/catch and rethrow `ImportArchiveUnreadableError`
     * (apps/api/src/import/domain/errors.ts — new error, code
     * `IMPORT_ARCHIVE_UNREADABLE`, no-argument constructor, same shape as
     * `ImportJobNotFoundError`) for ANY failure to parse the buffer as a
     * valid ZIP archive (garbage bytes, a truncated/corrupted file, ...).
     * ==========================================================================
     */

    it('entryNames throws ImportArchiveUnreadableError for a buffer that is not a ZIP file at all', () => {
      const garbage = Buffer.from('this is definitely not a zip file, just plain text bytes');

      expect(() => reader().entryNames(garbage)).toThrow(ImportArchiveUnreadableError);
    });

    it('readRelevantRows throws ImportArchiveUnreadableError for a buffer that is not a ZIP file at all', async () => {
      const garbage = Buffer.from('this is definitely not a zip file, just plain text bytes');

      await expect(reader().readRelevantRows(garbage)).rejects.toThrow(ImportArchiveUnreadableError);
    });

    it('entryNames throws ImportArchiveUnreadableError for a truncated (corrupted mid-file) ZIP buffer', () => {
      const validZip = buildZipBuffer([{ name: V2_CSV_NAME, content: 'key,value\na,1\n' }]);
      const truncated = validZip.subarray(0, Math.floor(validZip.length / 2));

      expect(() => reader().entryNames(truncated)).toThrow(ImportArchiveUnreadableError);
    });

    it('readRelevantRows throws ImportArchiveUnreadableError for a truncated (corrupted mid-file) ZIP buffer', async () => {
      const validZip = buildZipBuffer([{ name: V2_CSV_NAME, content: 'key,value\na,1\n' }]);
      const truncated = validZip.subarray(0, Math.floor(validZip.length / 2));

      await expect(reader().readRelevantRows(truncated)).rejects.toThrow(ImportArchiveUnreadableError);
    });

    it('never lets a raw fflate Error leak — the thrown error is an ImportArchiveUnreadableError instance, not a generic Error', () => {
      const garbage = Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04]);

      let caught: unknown;
      try {
        reader().entryNames(garbage);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ImportArchiveUnreadableError);
      expect((caught as Error).name).toBe('ImportArchiveUnreadableError');
    });
  });

  describe('ArchiveReaderPort conformance', () => {
    it('is assignable to ArchiveReaderPort (structural type check — fails to compile otherwise)', () => {
      const port: ArchiveReaderPort = new ZipArchiveReader();

      expect(typeof port.entryNames).toBe('function');
      expect(typeof port.readRelevantRows).toBe('function');
    });
  });
});

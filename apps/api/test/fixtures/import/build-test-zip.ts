/**
 * Minimal in-memory ZIP (PKZIP) writer used ONLY by import-related tests
 * (unit spec for `ZipArchiveReader` + the `import-http.e2e-spec.ts` e2e
 * suite) to synthesize small, fully synthetic "GDPR export"-shaped archives
 * without depending on any zip library (none is a dependency of `apps/api`
 * yet — the Green-phase developer picks one for the *production* reader; see
 * the hand-off notes). Every entry is written STORED (compression method 0,
 * no deflate) so this file has zero third-party dependencies of its own —
 * just `node:zlib`-free, hand-rolled CRC-32 and the well-known local-file-
 * header / central-directory / end-of-central-directory record layout
 * (PKWARE APPNOTE.TXT §4.3). The output is a byte-for-byte valid ZIP file
 * readable by any conformant reader (Node's `zlib.openAsBlob`, `yauzl`,
 * `unzipper`, `fflate`, `adm-zip`, the OS's own `unzip`, ...).
 *
 * This is fixture/test infrastructure, NOT production code — it deliberately
 * lives under `apps/api/test/fixtures/` rather than `apps/api/src/`.
 */

export interface TestZipEntry {
  /**
   * Entry name as it appears inside the archive. A trailing `/` marks a
   * directory entry (no content is written for it, matching how real zip
   * tools store empty directory placeholders) — used to test that
   * `ZipArchiveReader.entryNames()` filters directories out.
   */
  name: string;
  /** UTF-8 text content. Ignored (treated as empty) for directory entries. */
  content?: string;
}

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;

const CRC_TABLE = buildCrcTable();

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

/** Standard (non-cryptographic) CRC-32, as required by the ZIP format. */
function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    const byte = data[i];
    if (byte === undefined) {
      throw new Error('unreachable: index within buffer bounds');
    }
    const tableEntry = CRC_TABLE[(crc ^ byte) & 0xff];
    if (tableEntry === undefined) {
      throw new Error('unreachable: CRC table is fully populated (256 entries)');
    }
    crc = tableEntry ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isDirectoryEntry(entry: TestZipEntry): boolean {
  return entry.name.endsWith('/');
}

/**
 * Builds a minimal, valid, STORED-only (uncompressed) ZIP archive in memory
 * from a list of `{ name, content }` entries. Entries whose `name` ends with
 * `/` are written as empty directory placeholders (no file data, no CRC to
 * speak of — written as 0).
 *
 * Deliberately does NOT sanitize/validate entry names (e.g. `../evil.txt` is
 * written verbatim) — the whole point is to let tests construct
 * maliciously-shaped archives to exercise `ZipArchiveReader`'s own zip-slip
 * defenses.
 */
export function buildZipBuffer(entries: TestZipEntry[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, 'utf8');
    const isDirectory = isDirectoryEntry(entry);
    const contentBuffer = isDirectory ? Buffer.alloc(0) : Buffer.from(entry.content ?? '', 'utf8');
    const crc = isDirectory ? 0 : crc32(contentBuffer);
    const size = contentBuffer.length;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(LOCAL_FILE_HEADER_SIGNATURE, 0);
    localHeader.writeUInt16LE(20, 4); // version needed to extract
    localHeader.writeUInt16LE(0, 6); // general purpose bit flag
    localHeader.writeUInt16LE(0, 8); // compression method: stored
    localHeader.writeUInt16LE(0, 10); // last mod file time
    localHeader.writeUInt16LE(0x21, 12); // last mod file date (an arbitrary fixed valid DOS date)
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(size, 18); // compressed size == uncompressed size (stored)
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    const localEntry = Buffer.concat([localHeader, nameBuffer, contentBuffer]);
    localChunks.push(localEntry);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(CENTRAL_DIRECTORY_SIGNATURE, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed to extract
    centralHeader.writeUInt16LE(0, 8); // general purpose bit flag
    centralHeader.writeUInt16LE(0, 10); // compression method: stored
    centralHeader.writeUInt16LE(0, 12); // last mod file time
    centralHeader.writeUInt16LE(0x21, 14); // last mod file date
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra field length
    centralHeader.writeUInt16LE(0, 32); // file comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attributes
    centralHeader.writeUInt32LE(isDirectory ? 0x10 : 0, 38); // external file attributes (0x10 = MS-DOS directory bit)
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralChunks.push(Buffer.concat([centralHeader, nameBuffer]));

    offset += localEntry.length;
  }

  const localSection = Buffer.concat(localChunks);
  const centralSection = Buffer.concat(centralChunks);

  const endOfCentralDirectory = Buffer.alloc(22);
  endOfCentralDirectory.writeUInt32LE(END_OF_CENTRAL_DIRECTORY_SIGNATURE, 0);
  endOfCentralDirectory.writeUInt16LE(0, 4); // number of this disk
  endOfCentralDirectory.writeUInt16LE(0, 6); // disk where central directory starts
  endOfCentralDirectory.writeUInt16LE(entries.length, 8); // number of entries on this disk
  endOfCentralDirectory.writeUInt16LE(entries.length, 10); // total number of entries
  endOfCentralDirectory.writeUInt32LE(centralSection.length, 12); // size of central directory
  endOfCentralDirectory.writeUInt32LE(localSection.length, 16); // offset of start of central directory
  endOfCentralDirectory.writeUInt16LE(0, 20); // .ZIP file comment length

  return Buffer.concat([localSection, centralSection, endOfCentralDirectory]);
}

/** A syntactically valid ZIP archive with zero entries. */
export function buildEmptyZipBuffer(): Buffer {
  return buildZipBuffer([]);
}

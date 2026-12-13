import { Injectable } from '@nestjs/common';
import { unzip, unzipSync, type Unzipped } from 'fflate';

import { parseCsv } from '../domain/parsing/csv.reader.js';
import type { ArchiveReaderPort, ArchiveRow } from '../application/ports/archive-reader.port.js';
import { ImportArchiveTooLargeError, ImportArchiveUnreadableError } from '../domain/errors.js';
import { MAX_DECOMPRESSED_BYTES, MAX_IMPORT_ROWS } from './zip-archive.constants.js';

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

const MAX_ENTRIES = 256;
const INFLATE_TIMEOUT_MS = 15_000;

function isSafeEntryName(name: string): boolean {
  return !name.endsWith('/') && !name.endsWith(':Zone.Identifier') &&
    !name.startsWith('/') && !name.includes('\\') && !name.split('/').includes('..');
}

@Injectable()
export class ZipArchiveReader implements ArchiveReaderPort {
  constructor(
    private readonly maxDecompressedBytes: number = MAX_DECOMPRESSED_BYTES,
    private readonly maxRows: number = MAX_IMPORT_ROWS,
  ) {}

  entryNames(zip: Buffer): string[] {
    return [...this.inspect(zip, isSafeEntryName)];
  }

  async readRelevantRows(zip: Buffer): Promise<ArchiveRow[]> {
    const names = this.inspect(zip, (name) => isSafeEntryName(name) && RELEVANT_FILE_NAMES.has(name));
    const entries = await this.inflate(zip, names);
    const rows: ArchiveRow[] = [];
    let actualBytes = 0;

    for (const name of names) {
      const data = entries[name];
      if (data === undefined) throw new ImportArchiveUnreadableError();
      actualBytes += data.byteLength;
      if (actualBytes > this.maxDecompressedBytes) throw new ImportArchiveTooLargeError();
      const content = Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8');
      const parsed = parseCsv(content);
      if (rows.length + parsed.rows.length > this.maxRows) throw new ImportArchiveTooLargeError();
      for (const row of parsed.rows) {
        rows.push({ fileTag: name, rowNumber: row.rowNumber, columns: row.columns });
      }
    }
    return rows;
  }

  /** Scan the central directory before allocating output or starting a worker. */
  private inspect(zip: Buffer, include: (name: string) => boolean): Set<string> {
    let count = 0;
    let bytes = 0;
    const names = new Set<string>();
    try {
      unzipSync(zip, {
        filter: (file) => {
          count += 1;
          if (count > MAX_ENTRIES) throw new ImportArchiveTooLargeError();
          if (include(file.name)) {
            bytes += file.originalSize;
            if (bytes > this.maxDecompressedBytes) throw new ImportArchiveTooLargeError();
            if (names.has(file.name)) throw new ImportArchiveUnreadableError();
            names.add(file.name);
          }
          return false;
        },
      });
    } catch (error) {
      if (error instanceof ImportArchiveTooLargeError) throw error;
      throw new ImportArchiveUnreadableError();
    }
    return names;
  }

  private inflate(zip: Buffer, names: ReadonlySet<string>): Promise<Unzipped> {
    return new Promise((resolve, reject) => {
      let cancel: () => void = () => undefined;
      const timer = setTimeout(() => {
        cancel();
        reject(new ImportArchiveUnreadableError());
      }, INFLATE_TIMEOUT_MS);
      try {
        cancel = unzip(zip, { filter: (file) => names.has(file.name) }, (error, files) => {
          clearTimeout(timer);
          if (error) {
            reject(new ImportArchiveUnreadableError());
          } else {
            resolve(files);
          }
        });
      } catch {
        clearTimeout(timer);
        reject(new ImportArchiveUnreadableError());
      }
    });
  }
}

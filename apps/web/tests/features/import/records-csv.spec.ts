/**
 * RED phase — Feature B (front): pure CSV serialisation of unresolved records.
 *
 * Production code under test does not exist yet:
 *   - src/features/import/lib/records-csv.ts  →  recordsToCsv()
 *
 * ────────────────────────────────────────────────────────────────────────
 * NOTE FOR THE GREEN-PHASE DEVELOPER — required symbol/contract
 * (src/features/import/lib/records-csv.ts):
 *
 *   export function recordsToCsv(items: readonly ImportRecord[]): string
 *
 * This is a PURE function — no DOM, no Blob, no download side effect. It is
 * unit-tested here in isolation; the click handler in UnresolvedRecordsList
 * only wires its output into a separate `downloadTextFile` helper (which is
 * what the component test spies on). Splitting the two keeps the escaping
 * logic verifiable without touching URL.createObjectURL / anchor clicks.
 *
 * Contract locked by these tests (RFC 4180 flavour):
 *   - Column order + header line, EXACTLY: `rowNumber,fileTag,resolutionNote`
 *   - Records are joined by CRLF ("\r\n"); NO trailing newline after the last
 *     record. An empty `items` array yields JUST the header line (no CRLF).
 *   - `null` cells (rowNumber, resolutionNote) serialise to an EMPTY string.
 *   - A field is quoted (wrapped in double quotes) iff it contains a comma,
 *     a double quote, a CR or an LF. Inside a quoted field every `"` is
 *     doubled (`"` → `""`). Fields without special chars are emitted raw.
 * ────────────────────────────────────────────────────────────────────────
 */
import { describe, expect, it } from 'vitest';

import type { ImportRecord } from '@arcatv/shared';

import { recordsToCsv } from '../../../src/features/import/lib/records-csv.js';

const HEADER = 'rowNumber,fileTag,resolutionNote';

function record(overrides: Partial<ImportRecord> = {}): ImportRecord {
  return {
    id: '66666666-6666-4666-8666-666666666666',
    rowNumber: 12,
    resolutionNote: 'No match',
    fileTag: 'seen_episode',
    title: 'Some Title',
    mediaType: 'show',
    ...overrides,
  };
}

describe('recordsToCsv', () => {
  it('should emit only the header line for an empty list', () => {
    expect(recordsToCsv([])).toBe(HEADER);
  });

  it('should emit the header followed by one CRLF-separated data row per record', () => {
    const csv = recordsToCsv([record({ rowNumber: 12, fileTag: 'seen_episode', resolutionNote: 'No match' })]);

    expect(csv).toBe(`${HEADER}\r\n12,seen_episode,No match`);
  });

  it('should place columns in rowNumber,fileTag,resolutionNote order', () => {
    const csv = recordsToCsv([record({ rowNumber: 7, fileTag: 'follow', resolutionNote: 'note' })]);
    const dataRow = csv.split('\r\n')[1];

    expect(dataRow).toBe('7,follow,note');
  });

  it('should serialise null rowNumber and null resolutionNote as empty cells', () => {
    const csv = recordsToCsv([record({ rowNumber: null, fileTag: 'tracking', resolutionNote: null })]);

    expect(csv).toBe(`${HEADER}\r\n,tracking,`);
  });

  it('should join multiple records with CRLF and no trailing newline', () => {
    const csv = recordsToCsv([
      record({ rowNumber: 1, fileTag: 'a', resolutionNote: 'x' }),
      record({ rowNumber: 2, fileTag: 'b', resolutionNote: 'y' }),
    ]);

    expect(csv).toBe(`${HEADER}\r\n1,a,x\r\n2,b,y`);
    expect(csv.endsWith('\r\n')).toBe(false);
  });

  it('should quote a field that contains a comma', () => {
    const csv = recordsToCsv([record({ rowNumber: 12, fileTag: 'seen_episode', resolutionNote: 'No match, sorry' })]);

    expect(csv).toBe(`${HEADER}\r\n12,seen_episode,"No match, sorry"`);
  });

  it('should quote a field with double quotes and double the inner quotes', () => {
    const csv = recordsToCsv([record({ rowNumber: 12, fileTag: 'seen_episode', resolutionNote: 'He said "hi"' })]);

    expect(csv).toBe(`${HEADER}\r\n12,seen_episode,"He said ""hi"""`);
  });

  it('should quote a field that contains a newline, preserving the newline inside the quotes', () => {
    const csv = recordsToCsv([record({ rowNumber: 12, fileTag: 'seen_episode', resolutionNote: 'line1\nline2' })]);

    expect(csv).toBe(`${HEADER}\r\n12,seen_episode,"line1\nline2"`);
  });

  it('should also escape special characters appearing in fileTag', () => {
    const csv = recordsToCsv([record({ rowNumber: 3, fileTag: 'tag,with,commas', resolutionNote: 'ok' })]);

    expect(csv).toBe(`${HEADER}\r\n3,"tag,with,commas",ok`);
  });

  it('should leave a plain field unquoted', () => {
    const csv = recordsToCsv([record({ rowNumber: 3, fileTag: 'plain', resolutionNote: 'simple' })]);

    expect(csv).toBe(`${HEADER}\r\n3,plain,simple`);
  });
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from '@jest/globals';

import { parseCsv, parseCsvLine } from './csv.reader.js';

/**
 * Pure domain parser — no I/O of its own. It only ever sees a raw CSV line
 * (or the full raw content of a file, already read by an infrastructure
 * adapter) and turns it into structured data.
 *
 * TV Time's GDPR export (`tracking-prod-records-v2.csv` and friends) is a
 * real-world CSV: quoted fields with embedded commas, doubled-quote escaping,
 * and — because it's a polymorphic, hand-rolled export — rows that don't
 * always have the same number of columns as the header. None of that may
 * ever throw (docs/import-schema.md §5.5, InitialPrompt.md §5 "robustesse").
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   function parseCsvLine(line: string): string[];
 *   function parseCsv(content: string): {
 *     header: string[];
 *     rows: Array<{ rowNumber: number; columns: Record<string, string> }>;
 *   };
 */

const specDir = path.dirname(fileURLToPath(import.meta.url));

function readFixture(name: string): string {
  const fixturePath = path.resolve(specDir, '../../../../test/fixtures/import', name);
  return readFileSync(fixturePath, 'utf-8');
}

describe('parseCsvLine', () => {
  it('should split a simple comma-separated line into fields', () => {
    const fields = parseCsvLine('a,b,c');

    expect(fields).toEqual(['a', 'b', 'c']);
  });

  it('should treat a comma inside double quotes as part of a single field', () => {
    const fields = parseCsvLine('a,"b, with a comma",c');

    expect(fields).toEqual(['a', 'b, with a comma', 'c']);
  });

  it('should unescape a doubled double-quote ("") inside a quoted field', () => {
    const fields = parseCsvLine('"va""lue with ""escaped"" quotes",b2,c2');

    expect(fields).toEqual(['va"lue with "escaped" quotes', 'b2', 'c2']);
  });

  it('should return an empty string for a field between two consecutive commas', () => {
    const fields = parseCsvLine('a,,c');

    expect(fields).toEqual(['a', '', 'c']);
  });

  it('should return a single empty-string field for an empty line', () => {
    const fields = parseCsvLine('');

    expect(fields).toEqual(['']);
  });

  it('should strip the surrounding quotes from a fully quoted field with no special characters', () => {
    const fields = parseCsvLine('"plain value",b');

    expect(fields).toEqual(['plain value', 'b']);
  });

  it('should not throw for a line with an unbalanced/unterminated quote', () => {
    expect(() => parseCsvLine('a,"unterminated,c')).not.toThrow();
  });

  it('should not throw for a line made only of commas', () => {
    expect(() => parseCsvLine(',,,,')).not.toThrow();
    expect(parseCsvLine(',,,,')).toEqual(['', '', '', '', '']);
  });

  it('should never throw across a handful of adversarial inputs', () => {
    const adversarialLines = [
      '"',
      '""',
      'a,"b""',
      ',"",',
      'a,b,"c',
      '   ',
      'a,"b\tc",d',
    ];

    for (const line of adversarialLines) {
      expect(() => parseCsvLine(line)).not.toThrow();
    }
  });
});

describe('parseCsv', () => {
  it('should associate each data row value with its header column name', () => {
    const content = 'col_a,col_b,col_c\nv1,v2,v3\n';

    const { header, rows } = parseCsv(content);

    expect(header).toEqual(['col_a', 'col_b', 'col_c']);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.columns).toEqual({ col_a: 'v1', col_b: 'v2', col_c: 'v3' });
  });

  it('should assign a 1-based rowNumber per data row, excluding the header', () => {
    const content = 'col_a,col_b\nfirst,row\nsecond,row\nthird,row\n';

    const { rows } = parseCsv(content);

    expect(rows.map((r) => r.rowNumber)).toEqual([1, 2, 3]);
  });

  it('should tolerate a data row with fewer columns than the header without throwing', () => {
    const content = readFixture('csv-quoting-edge-cases.csv');

    expect(() => parseCsv(content)).not.toThrow();

    const { rows } = parseCsv(content);
    const shortRow = rows.find((r) => r.columns['col_a'] === 'only_two_fields');

    expect(shortRow).toBeDefined();
    expect(shortRow?.columns['col_b']).toBe('no_third_column');
    expect(shortRow?.columns['col_c'] ?? '').toBe('');
  });

  it('should tolerate a data row with more columns than the header without throwing', () => {
    const content = readFixture('csv-quoting-edge-cases.csv');

    const { rows } = parseCsv(content);
    const longRow = rows.find((r) => r.columns['col_a'] === 'too');

    expect(longRow).toBeDefined();
    expect(longRow?.columns['col_b']).toBe('many');
    expect(longRow?.columns['col_c']).toBe('columns');
  });

  it('should keep a comma embedded in a quoted field as part of a single column value', () => {
    const content = readFixture('csv-quoting-edge-cases.csv');

    const { rows } = parseCsv(content);
    const quotedRow = rows.find((r) => r.columns['col_a'] === 'a');

    expect(quotedRow?.columns['col_b']).toBe('b, with a comma');
  });

  it('should unescape doubled quotes embedded in a quoted field', () => {
    const content = readFixture('csv-quoting-edge-cases.csv');

    const { rows } = parseCsv(content);
    const escapedRow = rows.find((r) => r.columns['col_b'] === 'b2');

    expect(escapedRow?.columns['col_a']).toBe('va"lue with "escaped" quotes');
  });

  it('should map an all-empty-fields row to empty-string values rather than throwing', () => {
    const content = readFixture('csv-quoting-edge-cases.csv');

    const { rows } = parseCsv(content);
    const emptyRow = rows[rows.length - 1];

    expect(emptyRow?.columns).toEqual({ col_a: '', col_b: '', col_c: '' });
  });

  it('should never throw when parsing the full polymorphic tracking-v2 sample fixture', () => {
    const content = readFixture('tracking-prod-records-v2.sample.csv');

    expect(() => parseCsv(content)).not.toThrow();

    const { header, rows } = parseCsv(content);

    expect(header).toHaveLength(27);
    expect(rows).toHaveLength(7);
  });

  it('should not produce a bogus trailing row for a final newline at the end of the file', () => {
    const content = 'col_a,col_b\nv1,v2\n';

    const { rows } = parseCsv(content);

    expect(rows).toHaveLength(1);
  });

  it('should not throw when given an empty content string', () => {
    expect(() => parseCsv('')).not.toThrow();
  });
});

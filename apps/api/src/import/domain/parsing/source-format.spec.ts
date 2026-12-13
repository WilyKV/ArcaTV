import { describe, expect, it } from '@jest/globals';

import { detectSourceFormat } from './source-format.js';

/**
 * Pure domain policy — no filesystem access. It only ever sees the list of
 * file names found inside an already-extracted GDPR export archive and
 * decides which generation of TV Time's export schema it's dealing with
 * (docs/import-schema.md §1: `tracking-prod-records-v2.csv` is the current,
 * polymorphic, primary source; `tracking-prod-records.csv` alone is the
 * legacy, movie-only format).
 *
 * Windows produces a `*.csv:Zone.Identifier` companion file for every
 * extracted CSV (77 bytes, "mark of the web" metadata) — these must be
 * ignored when detecting the format, never mistaken for the real file.
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   type SourceFormat = 'v2-consolidated' | 'legacy' | 'unknown';
 *   function detectSourceFormat(fileNames: string[]): SourceFormat;
 */

describe('detectSourceFormat', () => {
  it('should detect "v2-consolidated" when tracking-prod-records-v2.csv is present', () => {
    const result = detectSourceFormat([
      'tracking-prod-records-v2.csv',
      'user_tv_show_data.csv',
    ]);

    expect(result).toBe('v2-consolidated');
  });

  it('should detect "legacy" when only tracking-prod-records.csv is present (no v2 file)', () => {
    const result = detectSourceFormat(['tracking-prod-records.csv', 'user.csv']);

    expect(result).toBe('legacy');
  });

  it('should detect "unknown" when neither tracking file is present', () => {
    const result = detectSourceFormat(['user.csv', 'followed_tv_show.csv']);

    expect(result).toBe('unknown');
  });

  it('should detect "unknown" for an empty file list', () => {
    expect(detectSourceFormat([])).toBe('unknown');
  });

  it('should prefer "v2-consolidated" over "legacy" when both files are present', () => {
    const result = detectSourceFormat([
      'tracking-prod-records-v2.csv',
      'tracking-prod-records.csv',
    ]);

    expect(result).toBe('v2-consolidated');
  });

  it('should ignore a *.csv:Zone.Identifier companion file and not mistake it for the real CSV', () => {
    const result = detectSourceFormat(['tracking-prod-records-v2.csv:Zone.Identifier']);

    expect(result).toBe('unknown');
  });

  it('should still detect "v2-consolidated" when the real file is accompanied by its Zone.Identifier', () => {
    const result = detectSourceFormat([
      'tracking-prod-records-v2.csv',
      'tracking-prod-records-v2.csv:Zone.Identifier',
      'tracking-prod-records.csv:Zone.Identifier',
    ]);

    expect(result).toBe('v2-consolidated');
  });

  it('should still detect "legacy" when the real legacy file is accompanied by its Zone.Identifier and v2 is absent', () => {
    const result = detectSourceFormat([
      'tracking-prod-records.csv',
      'tracking-prod-records.csv:Zone.Identifier',
    ]);

    expect(result).toBe('legacy');
  });

  it('should never throw for unusual/empty entries in the file list', () => {
    const adversarialInputs = [[''], ['   '], ['tracking-prod-records-v2.csv', ''], ['/weird/path/tracking-prod-records-v2.csv']];

    for (const fileNames of adversarialInputs) {
      expect(() => detectSourceFormat(fileNames)).not.toThrow();
    }
  });
});

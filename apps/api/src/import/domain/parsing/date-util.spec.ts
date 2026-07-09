import { describe, expect, it } from '@jest/globals';

import { parseTvTimeDate } from './date.util.js';

/**
 * Pure domain date parser — no I/O, no clock singleton. TV Time's GDPR
 * export mixes three date encodings across its various CSV files
 * (docs/import-schema.md §5.4):
 *
 *   1. `YYYY-MM-DD HH:MM:SS`, always UTC (e.g. `created_at`, `updated_at`).
 *   2. Epoch **microseconds** as a plain integer string
 *      (e.g. `followed_at=1660438820605345`).
 *   3. Epoch microseconds in scientific-notation float form
 *      (e.g. `watch_date:1.660438709381658e+15` inside a Go-map).
 *
 * A malformed/unrecognized/empty value must NEVER throw — it must be
 * reported as `null` so the calling parser can flag the item as invalid
 * without crashing the whole import (InitialPrompt.md §5 "robustesse").
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   function parseTvTimeDate(raw: string): string | null; // ISO 8601 UTC
 */

describe('parseTvTimeDate', () => {
  describe('"YYYY-MM-DD HH:MM:SS" format (interpreted as UTC)', () => {
    it('should parse it into an ISO 8601 UTC string', () => {
      const result = parseTvTimeDate('2022-08-15 13:48:53');

      expect(result).toBe('2022-08-15T13:48:53.000Z');
    });

    it('should interpret the naive date/time as UTC, not local time', () => {
      const result = parseTvTimeDate('2022-01-01 00:00:00');

      expect(result).toBe('2022-01-01T00:00:00.000Z');
    });
  });

  describe('epoch microseconds (plain integer string)', () => {
    it('should convert microseconds since epoch to an ISO 8601 UTC string', () => {
      const raw = '1660438820605345';
      const expectedIso = new Date(Number(raw) / 1000).toISOString();

      const result = parseTvTimeDate(raw);

      expect(result).toBe(expectedIso);
    });

    it('should produce a string parseable back into the same instant', () => {
      const raw = '1745265434146011';

      const result = parseTvTimeDate(raw);

      expect(result).not.toBeNull();
      expect(new Date(result ?? '').getTime()).toBe(Math.round(Number(raw) / 1000));
    });
  });

  describe('epoch microseconds (scientific-notation float)', () => {
    it('should convert a scientific-notation microsecond epoch to an ISO 8601 UTC string', () => {
      const raw = '1.660438709381658e+15';
      const expectedIso = new Date(Number(raw) / 1000).toISOString();

      const result = parseTvTimeDate(raw);

      expect(result).toBe(expectedIso);
    });

    it('should handle a scientific-notation value with a lowercase exponent marker', () => {
      const raw = '1.6e+15';
      const expectedIso = new Date(Number(raw) / 1000).toISOString();

      const result = parseTvTimeDate(raw);

      expect(result).toBe(expectedIso);
    });
  });

  describe('unparseable or missing input', () => {
    it('should return null for an empty string', () => {
      expect(parseTvTimeDate('')).toBeNull();
    });

    it('should return null for a whitespace-only string', () => {
      expect(parseTvTimeDate('   ')).toBeNull();
    });

    it('should return null for non-date garbage text', () => {
      expect(parseTvTimeDate('not-a-date')).toBeNull();
    });

    it('should return null for a value that is only letters', () => {
      expect(parseTvTimeDate('fill-previous')).toBeNull();
    });

    it('should never throw regardless of how malformed the input is', () => {
      const adversarialInputs = [
        '',
        '   ',
        'NaN',
        'undefined',
        'null',
        '2022-13-45 99:99:99',
        '-1',
        '0',
        '1e',
        'e+15',
        '....',
        '2022-08-15T13:48:53Z',
      ];

      for (const input of adversarialInputs) {
        expect(() => parseTvTimeDate(input)).not.toThrow();
      }
    });
  });
});

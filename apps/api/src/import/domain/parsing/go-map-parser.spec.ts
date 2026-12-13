import { describe, expect, it } from '@jest/globals';

import { parseGoMap } from './go-map.parser.js';

/**
 * Pure domain parser — no I/O. TV Time's GDPR export embeds Go-lang
 * serialized maps in a few string columns (docs/import-schema.md §5.1),
 * most importantly `most_recent_ep_watched` in `tracking-prod-records-v2.csv`
 * (`user-series-*` rows):
 *
 *   map[ep_id:500002 ep_no:5 s_no:1 watch_date:1.660438709381658e+15 uuid:dddddddd-dddd-dddd-dddd-dddddddddddd]
 *
 * There is no formal grammar guarantee — this is a best-effort, regex-based
 * extraction of `key:value` pairs (InitialPrompt.md §5 "robustesse": a
 * malformed/foreign string must never throw, and must be reported (`null`)
 * rather than silently misinterpreted as a valid, empty result of a
 * completely different kind of input.
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   function parseGoMap(raw: string): Record<string, string> | null;
 */

describe('parseGoMap', () => {
  it('should parse a simple "map[key:value ...]" string into a key/value record', () => {
    const result = parseGoMap('map[ep_id:500002 ep_no:5 s_no:1]');

    expect(result).toEqual({ ep_id: '500002', ep_no: '5', s_no: '1' });
  });

  it('should keep a scientific-notation float value and a UUID value as plain strings', () => {
    const raw =
      'map[watch_date:1.660438709381658e+15 uuid:dddddddd-dddd-dddd-dddd-dddddddddddd]';

    const result = parseGoMap(raw);

    expect(result).toEqual({
      watch_date: '1.660438709381658e+15',
      uuid: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
    });
  });

  it('should parse the full most_recent_ep_watched shape observed in the export', () => {
    const raw =
      'map[ep_id:500002 ep_no:5 s_no:1 watch_date:1.660438709381658e+15 uuid:dddddddd-dddd-dddd-dddd-dddddddddddd]';

    const result = parseGoMap(raw);

    expect(result).toEqual({
      ep_id: '500002',
      ep_no: '5',
      s_no: '1',
      watch_date: '1.660438709381658e+15',
      uuid: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
    });
  });

  it('should tolerate repeated/irregular whitespace between pairs', () => {
    const result = parseGoMap('map[ep_id:500002    ep_no:5]');

    expect(result).toEqual({ ep_id: '500002', ep_no: '5' });
  });

  it('should return an empty record (not null) for an empty map "map[]"', () => {
    const result = parseGoMap('map[]');

    expect(result).toEqual({});
  });

  it('should return null for a string that is not a Go-map at all', () => {
    expect(parseGoMap('hello world')).toBeNull();
    expect(parseGoMap('12345')).toBeNull();
  });

  it('should return null for an empty string', () => {
    expect(parseGoMap('')).toBeNull();
  });

  it('should return null for a string missing the closing bracket', () => {
    expect(parseGoMap('map[ep_id:500002 ep_no:5')).toBeNull();
  });

  it('should return null for a string missing the "map[" prefix', () => {
    expect(parseGoMap('ep_id:500002 ep_no:5]')).toBeNull();
  });

  it('should never throw on adversarial/corrupted input', () => {
    const adversarialInputs = [
      'map[',
      'map]',
      'map[:]',
      'map[key:]',
      'map[:value]',
      'map[key1:val1 key2 key3:val3]',
      'map[[nested]]',
      '   ',
      'map[key:"quoted value"]',
    ];

    for (const input of adversarialInputs) {
      expect(() => parseGoMap(input)).not.toThrow();
    }
  });
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from '@jest/globals';

import { parseCsv } from './csv.reader.js';
import { parseTrackingV2Row } from './tracking-v2.parser.js';
import type { ImportItem } from '../model/import-item.js';

/**
 * Pure domain parser — no I/O, no TMDB/TVDB client. It only ever sees one
 * already-split CSV row (`{ rowNumber, columns }`, as produced by
 * `parseCsv`) from `tracking-prod-records-v2.csv` and turns it into a
 * normalized `ImportItem`, discriminating on the prefix of the `key` column
 * (docs/import-schema.md §3.1):
 *
 *   - `watch-episode-{showUuid}-{episodeUuid}` -> `watched-episode`
 *   - `user-series-{uuid}`                     -> `followed-series`
 *   - `tracking-stats`                         -> `ignored`
 *   - anything else                            -> `unknown`
 *
 * A row that matches a known prefix but is missing the fields required to
 * build a meaningful item (e.g. `s_id`/`season_number` non-numeric or
 * absent) must become `invalid` — reported, never thrown, never dropped
 * (InitialPrompt.md §5: "signaler, ne jamais supprimer silencieusement").
 *
 * Expected contract for the (not-yet-written) production module:
 *
 *   function parseTrackingV2Row(row: {
 *     rowNumber: number;
 *     columns: Record<string, string>;
 *   }): ImportItem;
 *
 * ...where `ImportItem` is the discriminated union defined in
 * `../model/import-item.ts` (see that file's expected shape below).
 */

/**
 * Expected `ImportItem` union (apps/api/src/import/domain/model/import-item.ts),
 * reproduced here only to document the contract this spec relies on:
 *
 *   type ImportItem =
 *     | { kind: 'watched-episode'; rowNumber: number; showTvdbId: number; seriesName: string;
 *         seasonNumber: number; episodeNumber: number; episodeTvdbId: number | null; watchedAt: string | null }
 *     | { kind: 'followed-series'; rowNumber: number; showTvdbId: number; seriesName: string;
 *         status: 'following' | 'archived' | 'for-later'; followedAt: string | null }
 *     | { kind: 'ignored'; rowNumber: number; reason: string }
 *     | { kind: 'unknown'; rowNumber: number; keyPrefix: string }
 *     | { kind: 'invalid'; rowNumber: number; reason: string };
 */

const V2_COLUMNS = [
  'user_id',
  'movie_watch_count',
  'total_series_runtime',
  'created_at',
  'series_follow_count',
  'updated_at',
  'ep_watch_count',
  'key',
  'total_movies_runtime',
  's_id',
  'is_followed',
  'series_name',
  'uuid',
  'followed_at',
  'is_for_later',
  'is_archived',
  'most_recent_ep_watched',
  'bulk_type',
  's_no',
  'season_number',
  'episode_number',
  'ep_id',
  'runtime',
  'ep_no',
  'is_unitary',
  'episode_id',
  'gsi',
] as const;

type V2Column = (typeof V2_COLUMNS)[number];

interface TrackingV2Row {
  rowNumber: number;
  columns: Record<string, string>;
}

function row(rowNumber: number, overrides: Partial<Record<V2Column, string>> = {}): TrackingV2Row {
  const columns: Record<string, string> = {};
  for (const column of V2_COLUMNS) {
    columns[column] = '';
  }
  return { rowNumber, columns: { ...columns, ...overrides } };
}

const specDir = path.dirname(fileURLToPath(import.meta.url));

function readFixtureRows(): TrackingV2Row[] {
  const fixturePath = path.resolve(
    specDir,
    '../../../../test/fixtures/import/tracking-prod-records-v2.sample.csv',
  );
  const content = readFileSync(fixturePath, 'utf-8');
  return parseCsv(content).rows;
}

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — code-review FIX4 companion coverage
 * (bound `parsePositiveIntegerColumn`'s digit count, tranche T-d GO-merge
 * follow-up)
 * ============================================================================
 * See `user-tv-show-data-parser.spec.ts`'s FIX4 note for the full rationale
 * (precision loss / potential `Infinity` from an unbounded digit-only
 * string reaching `Number()`, same failure class as FIX1's poison-pill
 * movie title). This file's `parseTrackingV2Row` uses its OWN independent
 * copy of `parsePositiveIntegerColumn` (`tracking-v2.parser.ts` lines
 * 35-41, byte-for-byte identical to `user-tv-show-data.parser.ts`'s copy)
 * for `s_id`, `season_number`, and `episode_number`. Fixing only the
 * `user_tv_show_data.csv` parser and leaving this one unpatched would keep
 * the exact same corrupted-id risk alive for `tracking-prod-records-v2.csv`
 * imports — this is why the review asked for coverage "des deux côtés".
 *
 * These tests apply the SAME bound (10 digits, `MAX_ID_DIGITS` below,
 * mirroring `MAX_TV_SHOW_ID_DIGITS` in the sibling spec) to `s_id`, and pin
 * the existing `invalid` reason strings this file already asserts elsewhere
 * (`'watch-episode row is missing a numeric s_id'` /
 * `'user-series row is missing a numeric s_id'`) — an oversized `s_id` is
 * just another way of saying "not a usable numeric id", so it reuses the
 * SAME code path/reason as the existing "missing"/"non-numeric" cases
 * above, no new reason string required.
 *
 * Only `s_id` is exercised below (not `season_number`/`episode_number`)
 * since all three route through the identical shared-by-copy-paste helper
 * in this file — fixing the helper once fixes all three call sites at
 * once; `s_id` is representative and keeps this addition minimal per the
 * review's "MINEUR défense" framing.
 * ============================================================================
 */
const MAX_ID_DIGITS = 10;

describe('parseTrackingV2Row', () => {
  describe('watch-episode-* -> watched-episode', () => {
    it('should map a valid watch-episode row to a fully populated watched-episode item', () => {
      const input = row(1, {
        user_id: '11111111',
        key: 'watch-episode-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        created_at: '2022-08-15 13:48:53',
        s_id: '100001',
        series_name: 'Série Exemple A',
        season_number: '2',
        episode_number: '13',
        episode_id: '500001',
        runtime: '3360',
        is_unitary: 'false',
        bulk_type: 'fill-previous',
      });

      const item = parseTrackingV2Row(input);

      expect(item).toEqual({
        kind: 'watched-episode',
        rowNumber: 1,
        showTvdbId: 100001,
        seriesName: 'Série Exemple A',
        seasonNumber: 2,
        episodeNumber: 13,
        episodeTvdbId: 500001,
        watchedAt: '2022-08-15T13:48:53.000Z',
      });
    });

    it('should default episodeTvdbId to null when episode_id is absent', () => {
      const input = row(2, {
        key: 'watch-episode-aaaa-bbbb',
        created_at: '2022-08-15 13:48:53',
        s_id: '100001',
        series_name: 'Série Exemple A',
        season_number: '1',
        episode_number: '1',
        episode_id: '',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('watched-episode');
      if (item.kind === 'watched-episode') {
        expect(item.episodeTvdbId).toBeNull();
      }
    });

    it('should set watchedAt to null (never throw) when created_at is unparseable', () => {
      const input = row(3, {
        key: 'watch-episode-aaaa-bbbb',
        created_at: 'not-a-date',
        s_id: '100001',
        series_name: 'Série Exemple A',
        season_number: '1',
        episode_number: '1',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('watched-episode');
      if (item.kind === 'watched-episode') {
        expect(item.watchedAt).toBeNull();
      }
    });

    it('should classify the row as invalid when s_id is missing', () => {
      const input = row(4, {
        key: 'watch-episode-gggg-hhhh',
        created_at: '2022-08-11 06:00:00',
        s_id: '',
        series_name: 'Série Exemple Incomplète',
        season_number: '4',
        episode_number: '4',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('invalid');
      if (item.kind === 'invalid') {
        expect(item.rowNumber).toBe(4);
        expect(item.reason.length).toBeGreaterThan(0);
      }
    });

    it('should classify the row as invalid when season_number is missing', () => {
      const input = row(5, {
        key: 'watch-episode-gggg-hhhh',
        created_at: '2022-08-11 06:00:00',
        s_id: '100005',
        series_name: 'Série Exemple Incomplète',
        season_number: '',
        episode_number: '4',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('invalid');
    });

    it('should classify the row as invalid when s_id is non-numeric', () => {
      const input = row(6, {
        key: 'watch-episode-gggg-hhhh',
        s_id: 'not-a-number',
        season_number: '1',
        episode_number: '1',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('invalid');
    });

    it('should classify the row as invalid when season_number is non-numeric', () => {
      const input = row(7, {
        key: 'watch-episode-gggg-hhhh',
        s_id: '100005',
        season_number: 'abc',
        episode_number: '1',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('invalid');
    });

    it('should classify the row as invalid when episode_number is missing', () => {
      const input = row(8, {
        key: 'watch-episode-gggg-hhhh',
        s_id: '100005',
        season_number: '1',
        episode_number: '',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('invalid');
    });

    it('should never throw, even when every field is blank', () => {
      const input = row(9, { key: 'watch-episode-' });

      expect(() => parseTrackingV2Row(input)).not.toThrow();
      expect(parseTrackingV2Row(input).kind).toBe('invalid');
    });
  });

  describe('user-series-* -> followed-series', () => {
    it('should map a followed (not archived, not for-later) row to status "following"', () => {
      const input = row(10, {
        key: 'user-series-cccccccc-cccc-cccc-cccc-cccccccccccc',
        s_id: '100002',
        series_name: 'Série Exemple B',
        uuid: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        is_followed: 'true',
        is_archived: 'false',
        is_for_later: 'false',
        followed_at: '1660438820605345',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('followed-series');
      if (item.kind === 'followed-series') {
        expect(item.showTvdbId).toBe(100002);
        expect(item.seriesName).toBe('Série Exemple B');
        expect(item.status).toBe('following');
        expect(item.followedAt).not.toBeNull();
      }
    });

    it('should map is_archived=true to status "archived"', () => {
      const input = row(11, {
        key: 'user-series-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
        s_id: '100003',
        series_name: 'Série Exemple C',
        is_followed: 'true',
        is_archived: 'true',
        is_for_later: 'false',
        followed_at: '1.660438709381658e+15',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('followed-series');
      if (item.kind === 'followed-series') {
        expect(item.status).toBe('archived');
      }
    });

    it('should map is_for_later=true to status "for-later"', () => {
      const input = row(12, {
        key: 'user-series-ffffffff-ffff-ffff-ffff-ffffffffffff',
        s_id: '100004',
        series_name: 'Série Exemple D',
        is_followed: 'true',
        is_archived: 'false',
        is_for_later: 'true',
        followed_at: '1660438820605345',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('followed-series');
      if (item.kind === 'followed-series') {
        expect(item.status).toBe('for-later');
      }
    });

    it('should convert an epoch-microseconds followed_at to an ISO 8601 UTC string', () => {
      const raw = '1660438820605345';
      const input = row(13, {
        key: 'user-series-cccccccc-cccc-cccc-cccc-cccccccccccc',
        s_id: '100002',
        series_name: 'Série Exemple B',
        followed_at: raw,
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('followed-series');
      if (item.kind === 'followed-series') {
        expect(item.followedAt).toBe(new Date(Number(raw) / 1000).toISOString());
      }
    });

    it('should convert a scientific-notation epoch followed_at to an ISO 8601 UTC string', () => {
      const raw = '1.660438709381658e+15';
      const input = row(14, {
        key: 'user-series-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
        s_id: '100003',
        series_name: 'Série Exemple C',
        followed_at: raw,
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('followed-series');
      if (item.kind === 'followed-series') {
        expect(item.followedAt).toBe(new Date(Number(raw) / 1000).toISOString());
      }
    });

    it('should set followedAt to null (never throw) when followed_at is missing/unparseable', () => {
      const input = row(15, {
        key: 'user-series-cccccccc-cccc-cccc-cccc-cccccccccccc',
        s_id: '100002',
        series_name: 'Série Exemple B',
        followed_at: '',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('followed-series');
      if (item.kind === 'followed-series') {
        expect(item.followedAt).toBeNull();
      }
    });

    it('should classify the row as invalid when s_id is missing', () => {
      const input = row(16, {
        key: 'user-series-cccccccc-cccc-cccc-cccc-cccccccccccc',
        s_id: '',
        series_name: 'Série Exemple B',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('invalid');
    });

    it('should classify the row as invalid when s_id is non-numeric', () => {
      const input = row(17, {
        key: 'user-series-cccccccc-cccc-cccc-cccc-cccccccccccc',
        s_id: 'abc',
        series_name: 'Série Exemple B',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('invalid');
    });
  });

  describe('tracking-stats -> ignored', () => {
    it('should classify a tracking-stats row as ignored', () => {
      const input = row(18, {
        key: 'tracking-stats',
        movie_watch_count: '120',
        total_series_runtime: '4000000',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('ignored');
      if (item.kind === 'ignored') {
        expect(item.rowNumber).toBe(18);
        expect(item.reason.length).toBeGreaterThan(0);
      }
    });
  });

  describe('unrecognized key prefix -> unknown', () => {
    it('should classify a row with an unrecognized key prefix as unknown', () => {
      const input = row(19, {
        key: 'some-unknown-type-iiiiiiii-iiii-iiii-iiii-iiiiiiiiiiii',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('unknown');
      if (item.kind === 'unknown') {
        expect(item.rowNumber).toBe(19);
        expect(typeof item.keyPrefix).toBe('string');
        expect(item.keyPrefix.length).toBeGreaterThan(0);
      }
    });

    it('should classify a row with a completely empty key as unknown or invalid, but never throw', () => {
      const input = row(20, { key: '' });

      expect(() => parseTrackingV2Row(input)).not.toThrow();
      expect(['unknown', 'invalid']).toContain(parseTrackingV2Row(input).kind);
    });
  });

  describe('robustness', () => {
    it('should preserve the source rowNumber unchanged for every kind of item', () => {
      const inputs = [
        row(101, { key: 'watch-episode-x', s_id: '1', season_number: '1', episode_number: '1' }),
        row(102, { key: 'user-series-x', s_id: '1', series_name: 'X' }),
        row(103, { key: 'tracking-stats' }),
        row(104, { key: 'totally-unknown-prefix' }),
      ];

      for (const input of inputs) {
        expect(parseTrackingV2Row(input).rowNumber).toBe(input.rowNumber);
      }
    });

    it('should never throw and should always produce an item with a known "kind" for every row of the real-shaped sample fixture', () => {
      const rows = readFixtureRows();
      const knownKinds = new Set(['watched-episode', 'followed-series', 'ignored', 'unknown', 'invalid']);

      expect(rows.length).toBeGreaterThan(0);

      for (const fixtureRow of rows) {
        let item: ImportItem | undefined;
        expect(() => {
          item = parseTrackingV2Row(fixtureRow);
        }).not.toThrow();
        expect(knownKinds.has(item?.kind ?? '')).toBe(true);
      }
    });

    it('should classify each row of the sample fixture with the expected kind, in file order', () => {
      const rows = readFixtureRows();
      const kinds = rows.map((fixtureRow) => parseTrackingV2Row(fixtureRow).kind);

      expect(kinds).toEqual([
        'watched-episode', // row 1: valid watch-episode
        'followed-series', // row 2: valid user-series (following) + Go-map + quoted comma
        'followed-series', // row 3: user-series archived, scientific-notation followed_at
        'followed-series', // row 4: user-series for-later
        'ignored', // row 5: tracking-stats
        'invalid', // row 6: watch-episode missing s_id/season_number
        'unknown', // row 7: unrecognized key prefix
      ]);
    });
  });

  describe('s_id digit-count bound (poison-pill defense — code-review FIX4, companion to user-tv-show-data-parser.spec.ts)', () => {
    it('classifies a watch-episode row as invalid when s_id is a 30-digit numeric string (grossly oversized)', () => {
      const input = row(21, {
        key: 'watch-episode-aaaa-bbbb',
        s_id: '1'.repeat(30),
        season_number: '1',
        episode_number: '1',
      });

      const item = parseTrackingV2Row(input);

      expect(item).toEqual({
        kind: 'invalid',
        rowNumber: 21,
        reason: 'watch-episode row is missing a numeric s_id',
      });
    });

    it('classifies a watch-episode row as watched-episode when s_id has exactly MAX_ID_DIGITS digits (boundary: at the bound is OK)', () => {
      const sId = '9'.repeat(MAX_ID_DIGITS);
      const input = row(22, {
        key: 'watch-episode-aaaa-bbbb',
        s_id: sId,
        season_number: '1',
        episode_number: '1',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('watched-episode');
      if (item.kind === 'watched-episode') {
        expect(item.showTvdbId).toBe(Number(sId));
      }
    });

    it('classifies a watch-episode row as invalid when s_id has MAX_ID_DIGITS + 1 digits (boundary: one digit over)', () => {
      const input = row(23, {
        key: 'watch-episode-aaaa-bbbb',
        s_id: '9'.repeat(MAX_ID_DIGITS + 1),
        season_number: '1',
        episode_number: '1',
      });

      const item = parseTrackingV2Row(input);

      expect(item.kind).toBe('invalid');
    });

    it('classifies a user-series row as invalid when s_id is a 30-digit numeric string (grossly oversized)', () => {
      const input = row(24, {
        key: 'user-series-cccccccc-cccc-cccc-cccc-cccccccccccc',
        s_id: '2'.repeat(30),
        series_name: 'Show With A Corrupted Id',
      });

      const item = parseTrackingV2Row(input);

      expect(item).toEqual({
        kind: 'invalid',
        rowNumber: 24,
        reason: 'user-series row is missing a numeric s_id',
      });
    });

    it('non-regression: a realistic short s_id (6 digits, well under the bound) still resolves normally on both row kinds', () => {
      const watchEpisodeInput = row(25, {
        key: 'watch-episode-aaaa-bbbb',
        s_id: '100001',
        season_number: '1',
        episode_number: '1',
      });
      const userSeriesInput = row(26, {
        key: 'user-series-cccccccc-cccc-cccc-cccc-cccccccccccc',
        s_id: '100002',
        series_name: 'Série Exemple B',
      });

      expect(parseTrackingV2Row(watchEpisodeInput).kind).toBe('watched-episode');
      expect(parseTrackingV2Row(userSeriesInput).kind).toBe('followed-series');
    });
  });
});

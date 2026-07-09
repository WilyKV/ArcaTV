import { describe, expect, it } from '@jest/globals';

import { parseUserTvShowDataRow } from './user-tv-show-data.parser.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-d1 (favorites parser)
 * ============================================================================
 * Pure domain parser, no I/O — mirrors the style of
 * `apps/api/src/import/domain/parsing/tracking-v2.parser.ts` (local
 * `column()` helper, tolerant integer helper, never throws). It only ever
 * sees one already-split CSV row (`{ rowNumber, columns }`, as produced by
 * `parseCsv` in `domain/parsing/csv.reader.ts`) from `user_tv_show_data.csv`
 * (docs/import-schema.md §3.4 — "Critique pour la migration").
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   // apps/api/src/import/domain/parsing/user-tv-show-data.parser.ts
 *   export interface UserTvShowDataRow {
 *     rowNumber: number;
 *     columns: Record<string, string>;
 *   }
 *   export function parseUserTvShowDataRow(row: UserTvShowDataRow): ImportItem
 *
 * Real columns confirmed against docs/import-schema.md §3.4 (NOT from
 * memory): `user_id`, `tv_show_id` (int, TheTVDB id), `tv_show_name`,
 * `is_followed` (int, `1`/`0`), `is_favorited` (int, `1`/`0` — "Source des
 * Favorites"), `nb_episodes_seen` (int). Only `tv_show_id`, `tv_show_name`
 * and `is_favorited` matter for this parser — `is_followed` and
 * `nb_episodes_seen` are out of scope here (follow status already comes from
 * `tracking-v2.parser.ts`'s `user-series-*` rows; `nb_episodes_seen` is not
 * consumed by T-d1).
 *
 * ----------------------------------------------------------------------------
 * NEW ImportItem VARIANT — the developer must add this to the union in
 * `apps/api/src/import/domain/model/import-item.ts` (append only, do not
 * replace any existing member; see `movie-parser.spec.ts` for the sibling
 * `watched-movie` variant added in the same tranche):
 *
 *   | {
 *       kind: 'favorited-series';
 *       rowNumber: number;
 *       showTvdbId: number;
 *       seriesName: string;
 *     }
 *
 * `showTvdbId` (not `tvShowId`) deliberately matches the existing
 * `followed-series` / `watched-episode` variants' naming
 * (`showTvdbId: number`, `domain/model/import-item.ts`) — this is the same
 * TheTVDB series id, just sourced from a different file.
 * ----------------------------------------------------------------------------
 *
 * DISPATCH RULE (checked in this order):
 *   1. `is_favorited` column value is exactly the string `'1'` -> attempt to
 *      build a `favorited-series` item (see step 2). ANY other value —
 *      `'0'`, empty string, or the column missing entirely (which
 *      `column()` normalizes to `''`, same helper as `tracking-v2.parser.ts`)
 *      — is treated identically as "not a favorited series" and produces
 *      `ignored`. This deliberately conflates "explicitly not favorited"
 *      and "favorited status unknown/absent": a row this parser cannot
 *      positively confirm as a favorite must never be promoted to one
 *      (CLAUDE.md priority #2 "Fiabilité" cuts both ways — no false
 *      positives, not just no data loss).
 *      Reason string (exact, asserted by this spec):
 *      `'row is not a favorited series (is_favorited is not "1")'`
 *   2. When `is_favorited === '1'`: `tv_show_id` must parse as a plain
 *      positive integer (same shape as `tracking-v2.parser.ts`'s
 *      `parsePositiveIntegerColumn` — digits only, no sign, no decimal).
 *      Empty or non-numeric -> `invalid` (NOT silently ignored/defaulted:
 *      unlike the movie parser's `watch_count`, `tv_show_id` is the only
 *      identifier this item has — there is nothing to fall back to, so it
 *      must be reported, matching `tracking-v2.parser.ts`'s
 *      `invalidItem(...)` pattern for a missing `s_id`).
 *      Reason string (exact, asserted by this spec):
 *      `'user_tv_show_data row is missing a numeric tv_show_id'`
 *   3. Otherwise -> `favorited-series` with `showTvdbId` (parsed int) and
 *      `seriesName` = `tv_show_name` column verbatim (empty string if
 *      absent — a blank series name is not a reason to drop a resolvable
 *      TVDB id, same "never silently drop an identifiable item" principle
 *      as the rest of this module).
 * ============================================================================
 */

const NOT_FAVORITED_REASON = 'row is not a favorited series (is_favorited is not "1")';
const MISSING_TV_SHOW_ID_REASON = 'user_tv_show_data row is missing a numeric tv_show_id';

function buildRow(columns: Partial<Record<string, string>>, rowNumber = 2) {
  return {
    rowNumber,
    columns: {
      user_id: '99999999',
      tv_show_id: '',
      tv_show_name: '',
      is_followed: '',
      is_favorited: '',
      nb_episodes_seen: '',
      ...columns,
    },
  };
}

describe('parseUserTvShowDataRow', () => {
  it('returns a "favorited-series" item when is_favorited="1" and tv_show_id is a valid positive integer', () => {
    // Arrange
    const row = buildRow({ is_favorited: '1', tv_show_id: '100003', tv_show_name: 'X' });

    // Act
    const result = parseUserTvShowDataRow(row);

    // Assert
    expect(result).toEqual({
      kind: 'favorited-series',
      rowNumber: 2,
      showTvdbId: 100003,
      seriesName: 'X',
    });
  });

  it('returns "ignored" when is_favorited="0"', () => {
    // Arrange
    const row = buildRow({ is_favorited: '0', tv_show_id: '100003', tv_show_name: 'Not A Favorite' });

    // Act
    const result = parseUserTvShowDataRow(row);

    // Assert
    expect(result).toEqual({ kind: 'ignored', rowNumber: 2, reason: NOT_FAVORITED_REASON });
  });

  it('returns "invalid" when is_favorited="1" but tv_show_id is empty', () => {
    // Arrange
    const row = buildRow({ is_favorited: '1', tv_show_id: '', tv_show_name: 'Mystery Show' });

    // Act
    const result = parseUserTvShowDataRow(row);

    // Assert
    expect(result).toEqual({ kind: 'invalid', rowNumber: 2, reason: MISSING_TV_SHOW_ID_REASON });
  });

  it('returns "invalid" when is_favorited="1" but tv_show_id is non-numeric', () => {
    // Arrange
    const row = buildRow({ is_favorited: '1', tv_show_id: 'not-a-number', tv_show_name: 'Mystery Show' });

    // Act
    const result = parseUserTvShowDataRow(row);

    // Assert
    expect(result).toEqual({ kind: 'invalid', rowNumber: 2, reason: MISSING_TV_SHOW_ID_REASON });
  });

  it('returns "ignored" when is_favorited is absent entirely (treated as non-favorite, not invalid)', () => {
    // Arrange — columns dict genuinely has no `is_favorited` key at all (as
    // opposed to the other tests, which set it to an explicit '' or '0');
    // `column()` must normalize a missing key the same way as an empty
    // value, mirroring `tracking-v2.parser.ts`'s `row.columns[name] ?? ''`.
    const columns: Record<string, string> = {
      user_id: '99999999',
      tv_show_id: '100003',
      tv_show_name: 'Some Show',
      is_followed: '',
      nb_episodes_seen: '',
    };
    const row = { rowNumber: 2, columns };

    // Act
    const result = parseUserTvShowDataRow(row);

    // Assert
    expect(result).toEqual({ kind: 'ignored', rowNumber: 2, reason: NOT_FAVORITED_REASON });
  });
});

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

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — code-review FIX4 (bound
 * `parsePositiveIntegerColumn`'s digit count, tranche T-d GO-merge follow-up)
 * ============================================================================
 * REVIEW FINDING BEING FIXED: `tv_show_id` is only checked against
 * `/^\d+$/` (digits-only) with NO upper bound on digit COUNT. A
 * pathological/corrupted row with a 20-, 30-, or more-digit `tv_show_id`
 * still matches that regex, so `Number(trimmed)` runs on it. For very long
 * digit strings this either (a) silently produces an imprecise
 * floating-point integer far outside any real TheTVDB id space (JS numbers
 * lose integer precision past 2^53 ≈ 16 digits) — corrupting `showTvdbId`
 * with a WRONG id rather than reporting the row, or (b) for extreme digit
 * counts (~309+) produces `Infinity`, which fails `.int()` in any Zod schema
 * this id is later validated against (e.g. `externalTvdbIdSchema` in
 * packages/shared/src/contracts/catalog.contract.ts) — the same "uncaught
 * ZodError deep in the pipeline" failure class as FIX1's poison-pill movie
 * title, just via a different field. Either outcome is worse than simply
 * reporting the row as `invalid` up front.
 *
 * TARGET FIX: bound the number of digits `parsePositiveIntegerColumn`
 * accepts (this file's local copy, `user-tv-show-data.parser.ts` lines
 * 28-34) to a sane maximum — recommended 10 digits (comfortably above any
 * real TheTVDB id, which are small integers today, while still rejecting
 * pathological input long before precision loss or Infinity can occur:
 * 10 digits is always well within `Number.MAX_SAFE_INTEGER`'s 16-digit
 * range). A `tv_show_id` beyond that digit count must be treated EXACTLY
 * like a non-numeric/missing one for this parser: `parsePositiveIntegerColumn`
 * returns `null`, and `parseUserTvShowDataRow` falls through to the
 * existing `invalid` branch with the EXISTING `MISSING_TV_SHOW_ID_REASON`
 * (no new reason string needed — "too many digits" is just another way of
 * saying "not a usable numeric id", matching this parser's existing
 * semantics for `tv_show_id`, the row's only identifier).
 *
 * ----------------------------------------------------------------------------
 * DUPLICATION WARNING — READ BEFORE IMPLEMENTING:
 * `parsePositiveIntegerColumn` is NOT shared — it is independently
 * copy-pasted (byte-for-byte identical body) in TWO files:
 *   1. `apps/api/src/import/domain/parsing/user-tv-show-data.parser.ts`
 *      (lines 28-34) — this spec's subject.
 *   2. `apps/api/src/import/domain/parsing/tracking-v2.parser.ts`
 *      (lines 35-41) — used for `s_id`, `season_number`, `episode_number`.
 * Fixing ONLY this file's copy leaves `tracking-v2.parser.ts`'s `s_id`
 * (etc.) exposed to the exact same precision-loss/Infinity class of bug —
 * see `tracking-v2-parser.spec.ts`'s companion "FIX4" tests, added
 * alongside this note, which pin down the same digit-count bound for that
 * file's copy. BOTH copies must apply the same digit-count guard (same
 * value, 10, recommended) for both spec files to go green. If, while
 * implementing, you choose to extract a single shared helper (e.g. a new
 * `csv-row.util.ts` with `column()`/`parsePositiveIntegerColumn()`) instead
 * of patching both duplicates independently, that is a welcome
 * refactor-phase improvement — just make sure both this spec and
 * `tracking-v2-parser.spec.ts` still pass unchanged.
 *
 * NON-REGRESSION: do NOT break legitimate `tv_show_id` values. Every
 * existing test in this file uses `tv_show_id` values of 6 digits
 * (`'100003'`) — these, and any realistic id up to the chosen bound (10
 * digits), must keep working exactly as today.
 * ============================================================================
 */

const MAX_TV_SHOW_ID_DIGITS = 10;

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

  describe('tv_show_id digit-count bound (poison-pill defense — code-review FIX4)', () => {
    it('returns "invalid" when is_favorited="1" and tv_show_id is a 30-digit numeric string (grossly oversized, precision-loss/Infinity risk downstream)', () => {
      // Arrange
      const row = buildRow({
        is_favorited: '1',
        tv_show_id: '1'.repeat(30),
        tv_show_name: 'Show With A Corrupted Id',
      });

      // Act
      const result = parseUserTvShowDataRow(row);

      // Assert
      expect(result).toEqual({ kind: 'invalid', rowNumber: 2, reason: MISSING_TV_SHOW_ID_REASON });
    });

    it('returns a "favorited-series" item when tv_show_id has exactly MAX_TV_SHOW_ID_DIGITS digits (boundary: at the bound is OK)', () => {
      // Arrange
      const tvShowIdDigits = '9'.repeat(MAX_TV_SHOW_ID_DIGITS);
      const row = buildRow({
        is_favorited: '1',
        tv_show_id: tvShowIdDigits,
        tv_show_name: 'Show At The Digit Bound',
      });

      // Act
      const result = parseUserTvShowDataRow(row);

      // Assert
      expect(result).toEqual({
        kind: 'favorited-series',
        rowNumber: 2,
        showTvdbId: Number(tvShowIdDigits),
        seriesName: 'Show At The Digit Bound',
      });
    });

    it('returns "invalid" when tv_show_id has MAX_TV_SHOW_ID_DIGITS + 1 digits (boundary: one digit over)', () => {
      // Arrange
      const row = buildRow({
        is_favorited: '1',
        tv_show_id: '9'.repeat(MAX_TV_SHOW_ID_DIGITS + 1),
        tv_show_name: 'Show One Digit Over The Bound',
      });

      // Act
      const result = parseUserTvShowDataRow(row);

      // Assert
      expect(result).toEqual({ kind: 'invalid', rowNumber: 2, reason: MISSING_TV_SHOW_ID_REASON });
    });

    it('non-regression: a realistic short tv_show_id (6 digits, well under the bound) still resolves to "favorited-series"', () => {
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
  });
});

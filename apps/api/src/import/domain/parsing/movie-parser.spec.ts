import { describe, expect, it } from '@jest/globals';

import { parseMovieRow } from './movie.parser.js';

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — tranche T-d1 (movie parser)
 * ============================================================================
 * Pure domain parser, no I/O, no TMDB client — mirrors the style of
 * `apps/api/src/import/domain/parsing/tracking-v2.parser.ts` exactly (a
 * local `column()` helper reading `row.columns[name] ?? ''`, a tolerant
 * integer helper, never throws). It only ever sees one already-split CSV row
 * (`{ rowNumber, columns }`, as produced by `parseCsv` in
 * `domain/parsing/csv.reader.ts`) from `tracking-prod-records.csv` — the
 * LEGACY, movie-only file (docs/import-schema.md §3.2), NOT
 * `tracking-prod-records-v2.csv`.
 *
 * Expected contract for the (not-yet-written) production code:
 *
 *   // apps/api/src/import/domain/parsing/movie.parser.ts
 *   export interface MovieTrackingRow {
 *     rowNumber: number;
 *     columns: Record<string, string>;
 *   }
 *   export function parseMovieRow(row: MovieTrackingRow): ImportItem
 *
 * Real columns confirmed against docs/import-schema.md §3.2 (NOT from
 * memory): `watch_count`, `watches`, `user_id`, `movie_name`, `uuid`,
 * `rewatch_count`, `runtime`, `type`, `release_date`, `country`,
 * `created_at`, `updated_at` (+ 8 DynamoDB partition-key columns, hors-scope,
 * ignored). `type` observed value in the doc's own example is `follow`; the
 * doc also lists `list` as an existing value (§3.2 "Type : follow, list,
 * etc.") without a concrete example row for it — treat any row with
 * `type=list` as belonging to a *list* (handled entirely by the T-d/T-f
 * lists tranche, out of scope here), not as an individually-tracked movie.
 *
 * ----------------------------------------------------------------------------
 * NEW ImportItem VARIANT — the developer must add this to the union in
 * `apps/api/src/import/domain/model/import-item.ts` (do NOT replace any
 * existing member of the union, only append):
 *
 *   | {
 *       kind: 'watched-movie';
 *       rowNumber: number;
 *       movieName: string;
 *       releaseYear: number | null;
 *       watchCount: number;
 *     }
 *
 * Field naming deliberately mirrors the existing `followed-series` /
 * `watched-episode` variants (`rowNumber` first, camelCase, no
 * abbreviations) rather than the raw CSV column names.
 * ----------------------------------------------------------------------------
 *
 * AGGREGATE ROW DETECTION — ⚠️ UNCERTAIN, NEEDS CONFIRMATION AGAINST A REAL
 * SAMPLE ⚠️:
 *   docs/import-schema.md §3.2 states "Première ligne est un agrégat
 *   (`watch_count`=volume total)" but does NOT show the actual raw values of
 *   that row — none of the doc's worked examples (§2.2, §3.2) are the
 *   aggregate row itself, only ordinary movie rows. There is therefore no
 *   confirmed ground truth for which columns are empty on that row.
 *
 *   Rule adopted here (most defensible reading, chosen because it is also
 *   the field a `watched-movie` item cannot do without): an EMPTY
 *   `movie_name` marks the aggregate/total row. This is deliberately NOT
 *   "empty `uuid`" — `uuid` is TV Time's own internal per-movie identifier
 *   (docs/import-schema.md §2.2), and a row that aggregates "volume total"
 *   across all movies has no single movie identity, so both `movie_name`
 *   AND `uuid` are plausible tells; `movie_name` was picked because it's
 *   also the field this parser must have anyway to build a meaningful
 *   `watched-movie` item, making the check load-bearing rather than
 *   incidental.
 *
 *   ACTION REQUIRED before this rule ships: pull row 1 (rowNumber=1, the
 *   first data row after the header) of a real `tracking-prod-records.csv`
 *   export and confirm whether `movie_name` (and/or `uuid`) is actually
 *   empty there. If the real aggregate row turns out to have a non-empty
 *   `movie_name` (e.g. a literal like "TOTAL" or the row simply has an
 *   empty `type`/`uuid` instead), come back and adjust both this rule and
 *   the fixture in the "aggregate header row" test below — do not silently
 *   special-case `rowNumber === 1` instead, since that would misclassify a
 *   genuinely empty-titled real export from a different user whose data
 *   starts differently.
 *
 * WATCH_COUNT TOLERANCE — deliberately NOT `invalid` like
 * `tracking-v2.parser.ts`'s `parsePositiveIntegerColumn` (which returns
 * `null` and the row becomes `invalid`): here, a missing/non-numeric
 * `watch_count` defaults to `0` and the row is still a valid `watched-movie`.
 * Rationale: `watchCount` only ever drives the COMPLETED/PLANNED status
 * decision (see `tvtime-movie-to-track-status.spec.ts`), it is not required
 * to resolve *which* movie this is (that's `movieName`) — treating a bad
 * `watch_count` as `invalid` would silently drop a resolvable movie title
 * from the user's library, which is a strictly worse outcome than defaulting
 * the count to 0 (CLAUDE.md priority #1, "sans perte de données").
 *
 * release_date parsing: format observed is `YYYY-MM-DD` (docs/import-schema.md
 * §3.2 example: `release_date=2022-01-15`). Extract only the 4-digit year;
 * empty or any value not matching that shape (including partial/garbled
 * dates) becomes `releaseYear: null` — never throw, same "robustesse" rule as
 * `date.util.ts`'s `parseTvTimeDate`.
 *
 * DISPATCH PRIORITY (unambiguous ordering — check in this order):
 *   1. `movie_name` empty -> `ignored` (AGGREGATE_ROW_REASON), regardless of
 *      what `type` contains.
 *   2. else `type === 'list'` -> `ignored` (LIST_ROW_REASON).
 *   3. else -> `watched-movie`.
 *   This ordering is only actually exercised by a real export if a future
 *   sample turns out to have `type=list` on the aggregate row too — the
 *   tests below don't combine both conditions on one row, but the
 *   implementation must still pick a deterministic order rather than leave
 *   it as an accidental fallthrough.
 * ============================================================================
 */

const AGGREGATE_ROW_REASON =
  'movie row is the tracking-prod-records.csv aggregate/total row (movie_name is empty), not an individual movie';
const LIST_ROW_REASON = 'movie row belongs to a list, handled by the lists import tranche';

function buildMovieRow(columns: Partial<Record<string, string>>, rowNumber = 2) {
  return {
    rowNumber,
    columns: {
      movie_name: '',
      uuid: '',
      watch_count: '',
      rewatch_count: '',
      type: '',
      runtime: '',
      release_date: '',
      country: '',
      created_at: '',
      updated_at: '',
      ...columns,
    },
  };
}

describe('parseMovieRow', () => {
  it('returns "ignored" for the aggregate/total header row (empty movie_name, aggregate watch_count present)', () => {
    // Arrange
    const row = buildMovieRow({ movie_name: '', watch_count: '345', uuid: '' }, 1);

    // Act
    const result = parseMovieRow(row);

    // Assert
    expect(result).toEqual({ kind: 'ignored', rowNumber: 1, reason: AGGREGATE_ROW_REASON });
  });

  it('returns a "watched-movie" item for an ordinary type=follow row with a numeric watch_count and a valid release_date', () => {
    // Arrange
    const row = buildMovieRow({
      movie_name: 'Film Exemple 1',
      uuid: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      type: 'follow',
      watch_count: '3',
      release_date: '2022-01-15',
    });

    // Act
    const result = parseMovieRow(row);

    // Assert
    expect(result).toEqual({
      kind: 'watched-movie',
      rowNumber: 2,
      movieName: 'Film Exemple 1',
      releaseYear: 2022,
      watchCount: 3,
    });
  });

  it('returns watchCount:0 for a type=follow row whose watch_count is literally "0"', () => {
    // Arrange
    const row = buildMovieRow({
      movie_name: 'Never Watched Film',
      type: 'follow',
      watch_count: '0',
      release_date: '2019-06-01',
    });

    // Act
    const result = parseMovieRow(row);

    // Assert
    expect(result).toEqual({
      kind: 'watched-movie',
      rowNumber: 2,
      movieName: 'Never Watched Film',
      releaseYear: 2019,
      watchCount: 0,
    });
  });

  it('returns "ignored" for a type=list row (handled by the lists tranche, not an individually-tracked movie)', () => {
    // Arrange
    const row = buildMovieRow({
      movie_name: 'Film In A List',
      type: 'list',
      watch_count: '1',
      release_date: '2020-03-10',
    });

    // Act
    const result = parseMovieRow(row);

    // Assert
    expect(result).toEqual({ kind: 'ignored', rowNumber: 2, reason: LIST_ROW_REASON });
  });

  it('returns releaseYear:null when release_date is empty', () => {
    // Arrange
    const row = buildMovieRow({
      movie_name: 'Film Without A Date',
      type: 'follow',
      watch_count: '1',
      release_date: '',
    });

    // Act
    const result = parseMovieRow(row);

    // Assert
    expect(result).toMatchObject({ kind: 'watched-movie', releaseYear: null });
  });

  it('returns releaseYear:null when release_date is malformed', () => {
    // Arrange
    const row = buildMovieRow({
      movie_name: 'Film With A Garbled Date',
      type: 'follow',
      watch_count: '1',
      release_date: 'not-a-date',
    });

    // Act
    const result = parseMovieRow(row);

    // Assert
    expect(result).toMatchObject({ kind: 'watched-movie', releaseYear: null });
  });

  it('defaults watchCount to 0 (tolerant, never invalid) when watch_count is non-numeric', () => {
    // Arrange
    const row = buildMovieRow({
      movie_name: 'Film With Garbage Watch Count',
      type: 'follow',
      watch_count: 'not-a-number',
      release_date: '2021-05-05',
    });

    // Act
    const result = parseMovieRow(row);

    // Assert
    expect(result).toMatchObject({ kind: 'watched-movie', movieName: 'Film With Garbage Watch Count', watchCount: 0 });
  });

  it('defaults watchCount to 0 (tolerant, never invalid) when watch_count is absent entirely', () => {
    // Arrange
    const row = buildMovieRow({
      movie_name: 'Film With No Watch Count Column',
      type: 'follow',
      release_date: '2021-05-05',
    });

    // Act
    const result = parseMovieRow(row);

    // Assert
    expect(result).toMatchObject({ kind: 'watched-movie', movieName: 'Film With No Watch Count Column', watchCount: 0 });
  });
});

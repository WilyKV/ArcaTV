import { describe, expect, it } from '@jest/globals';

import { MAX_SEARCH_QUERY_LENGTH } from '@bingelog/shared';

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
 * ============================================================================
 * RED PHASE ADDENDUM — bug fix: `movieType` field (real movie status signal)
 * ============================================================================
 * WHY THIS IS RED RIGHT NOW: `parseMovieRow` currently builds the
 * `watched-movie` item WITHOUT a `movieType` field at all — every `toEqual`
 * assertion below that now includes `movieType: '...'` in its expected object
 * fails today (an extra expected key with no matching actual key), and every
 * NEW test in the "movieType field" describe block below fails outright
 * (`result.movieType` is `undefined`).
 *
 * BUG BEING FIXED (CLAUDE.md priority #1 — fiabilité de l'import): a real
 * `tracking-prod-records.csv` export NEVER populates `watch_count` (always
 * blank) — that column cannot signal "already watched" vs "to watch". The
 * REAL signal is the `type` column: `type='watch'` (97 rows in the sample,
 * ALL with a non-empty `watch_date_range_key`) means "genuinely watched";
 * `type='towatch'` (71 rows) means "on the watchlist"; `type='follow'` (166
 * rows, none carry a watch date) is tracked/followed but NOT provably
 * watched. `type='list'` is unchanged — still `ignored` upstream, never
 * reaches the `watched-movie` variant at all.
 *
 * FIELD ADDED to the `watched-movie` `ImportItem` variant (append-only, do
 * NOT remove `watchCount` — it stays, even though it is no longer the status
 * signal, since nothing in this tranche requires deleting it):
 *
 *   | {
 *       kind: 'watched-movie';
 *       rowNumber: number;
 *       movieName: string;
 *       releaseYear: number | null;
 *       watchCount: number;
 *       movieType: string;   // NEW — raw, TRIMMED value of the `type` column
 *     }
 *
 * `movieType` is the TRIMMED (via `.trim()`, same tolerance style as every
 * other string field this parser touches) raw value of the `type` CSV
 * column — `'watch' | 'towatch' | 'follow' | ''` in practice, but this parser
 * does NOT validate/enumerate the value (that is
 * `mapTvTimeMovieToTrackStatus`'s job, see its own spec) — any string,
 * including an unrecognized future TV Time type, passes through verbatim
 * (post-trim), never throws, never becomes `invalid` on account of `type`
 * alone.
 * ============================================================================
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

/**
 * ============================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — code-review FIX1 (poison-pill
 * `movie_name` defense, tranche T-d GO-merge follow-up)
 * ============================================================================
 * REVIEW FINDING BEING FIXED: an oversized `movie_name` (> the TMDB search
 * query bound) passes `parseMovieRow` unchecked today, becomes a
 * `watched-movie` `ImportItem`, and is later handed to
 * `ResolveMovieUseCase.resolveByTitle` -> `ResolveMediaByTitleUseCase` ->
 * the TMDB HTTP client, which does `searchQuerySchema.parse(query.title)`
 * (packages/shared/src/contracts/catalog.contract.ts,
 * apps/api/src/catalog/infrastructure/tmdb-http-client.ts). That schema is
 * `z.string().trim().min(1).max(MAX_SEARCH_QUERY_LENGTH)` — an oversized
 * title throws an uncaught `ZodError` that is NOT a modeled `MatchResult`
 * variant, so it propagates out of `resolveByTitle`/`execute()` entirely.
 * Net effect: one poisoned row (a movie title > 200 chars, which DOES happen
 * in real TV Time exports for anthology/compilation titles) can leave an
 * entire import job stuck in PROCESSING forever, and the failure is
 * deterministic — retrying the same job never converges. This violates
 * CLAUDE.md priority #1 ("Fiabilité de l'import ... sans perte de données").
 *
 * TARGET FIX — defense AT THE SOURCE, in `parseMovieRow` itself:
 *   - Add a length guard on `movie_name` (measured AFTER `.trim()`, to match
 *     `searchQuerySchema`'s own `.trim()` step — a title padded with
 *     whitespace that trims down to a valid length must not be rejected).
 *   - When the trimmed `movie_name` exceeds the bound -> return `{ kind:
 *     'invalid', rowNumber, reason: MOVIE_NAME_TOO_LONG_REASON }` (see exact
 *     reason string below) INSTEAD of `watched-movie`. The row becomes a
 *     reported, traceable `invalid` record (surfaced to the user as
 *     UNRESOLVED/needs-attention) — never a crash, never silently dropped.
 *   - Do NOT throw. Do NOT import Zod / `searchQuerySchema` itself into this
 *     pure domain parser (`movie.parser.ts` must stay dependency-light and
 *     never talk HTTP/TMDB-shaped types) — only import the plain numeric
 *     constant, exactly as this spec does below.
 *
 * BOUND VALUE & LOCATION — do not invent a new magic number:
 *   `MAX_SEARCH_QUERY_LENGTH` (packages/shared/src/contracts/catalog.contract.ts,
 *   currently `200`) is already exported from `@bingelog/shared` and is the
 *   REAL downstream constraint this guard exists to front-run. Recommended:
 *   in `movie.parser.ts`, `import { MAX_SEARCH_QUERY_LENGTH } from
 *   '@bingelog/shared';` and either use it directly or alias it locally,
 *   e.g. `const MAX_MOVIE_NAME_LENGTH = MAX_SEARCH_QUERY_LENGTH;` with a
 *   one-line comment explaining the alignment (this spec does the same
 *   aliasing below — keep the two in lockstep, do NOT hardcode `200` a
 *   second time). This spec imports `MAX_SEARCH_QUERY_LENGTH` directly so
 *   the tests stay correct even if TMDB's bound is ever revisited.
 *
 * DISPATCH ORDER — the new check is a NEW step 3, inserted BEFORE building
 * `watched-movie`, but it must NOT run ahead of the two existing `ignored`
 * checks (empty `movie_name` / `type === 'list'`):
 *   1. `movie_name` empty -> `ignored` (AGGREGATE_ROW_REASON) — unaffected,
 *      an empty string can never exceed the length bound anyway.
 *   2. `type === 'list'` -> `ignored` (LIST_ROW_REASON) — takes priority
 *      over the length check: a list-row's movie is out of scope for this
 *      tranche regardless of how long its name is, so it must stay
 *      `ignored`, never get reclassified as `invalid`. See the dedicated
 *      test below that pins this down.
 *   3. trimmed `movie_name` longer than `MAX_MOVIE_NAME_LENGTH` -> `invalid`
 *      (MOVIE_NAME_TOO_LONG_REASON) — NEW.
 *   4. else -> `watched-movie`, unchanged.
 *
 * REASON STRING: this spec asserts on SUBSTRINGS (`stringContaining`), not
 * an exact string, to leave the developer free wording latitude — unlike
 * `AGGREGATE_ROW_REASON`/`LIST_ROW_REASON` above (which are pinned exactly
 * because they're pure prose with no interpolated value). The reason text
 * MUST mention both "movie_name" and a word conveying "too long/exceeds" so
 * a human triaging UNRESOLVED rows can understand why at a glance.
 * ============================================================================
 */

// Kept as an alias of the real shared bound (not re-declared as a literal
// `200`) so this spec cannot silently drift from `MAX_SEARCH_QUERY_LENGTH`
// if that constant is ever tuned — see the NOTE above.
const MAX_MOVIE_NAME_LENGTH = MAX_SEARCH_QUERY_LENGTH;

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
      movieType: 'follow', // RED: parser does not populate movieType yet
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
      movieType: 'follow', // RED: parser does not populate movieType yet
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
    expect(result).toMatchObject({ kind: 'watched-movie', releaseYear: null, movieType: 'follow' });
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
    expect(result).toMatchObject({ kind: 'watched-movie', releaseYear: null, movieType: 'follow' });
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
    expect(result).toMatchObject({
      kind: 'watched-movie',
      movieName: 'Film With Garbage Watch Count',
      watchCount: 0,
      movieType: 'follow',
    });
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
    expect(result).toMatchObject({
      kind: 'watched-movie',
      movieName: 'Film With No Watch Count Column',
      watchCount: 0,
      movieType: 'follow',
    });
  });

  describe('movie_name length guard (poison-pill defense — code-review FIX1)', () => {
    it('returns "watched-movie" when movie_name is exactly MAX_MOVIE_NAME_LENGTH characters (boundary: at the bound is OK)', () => {
      // Arrange
      const movieName = 'A'.repeat(MAX_MOVIE_NAME_LENGTH);
      const row = buildMovieRow({
        movie_name: movieName,
        type: 'follow',
        watch_count: '1',
        release_date: '2020-01-01',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toEqual({
        kind: 'watched-movie',
        rowNumber: 2,
        movieName,
        releaseYear: 2020,
        watchCount: 1,
        movieType: 'follow', // RED: parser does not populate movieType yet
      });
    });

    it('returns "invalid" (never crashes) when movie_name is MAX_MOVIE_NAME_LENGTH + 1 characters (boundary: one over the bound)', () => {
      // Arrange
      const movieName = 'A'.repeat(MAX_MOVIE_NAME_LENGTH + 1);
      const row = buildMovieRow({
        movie_name: movieName,
        type: 'follow',
        watch_count: '1',
        release_date: '2020-01-01',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
      if (result.kind === 'invalid') {
        expect(result.rowNumber).toBe(2);
        expect(result.reason).toEqual(expect.stringContaining('movie_name'));
        expect(result.reason.toLowerCase()).toMatch(/exceed|too long|max/);
      }
    });

    it('returns "invalid" for a grossly oversized movie_name (e.g. 5000 characters), never throwing', () => {
      // Arrange
      const movieName = 'B'.repeat(5000);
      const row = buildMovieRow({
        movie_name: movieName,
        type: 'follow',
        watch_count: '1',
        release_date: '2020-01-01',
      });

      // Act & Assert
      expect(() => parseMovieRow(row)).not.toThrow();
      expect(parseMovieRow(row).kind).toBe('invalid');
    });

    it('measures the length AFTER trimming: a movie_name that only exceeds the bound because of surrounding whitespace stays "watched-movie"', () => {
      // Arrange — MAX_MOVIE_NAME_LENGTH core characters, padded with
      // leading/trailing whitespace that pushes the RAW length past the
      // bound but trims back down to exactly the bound.
      const core = 'C'.repeat(MAX_MOVIE_NAME_LENGTH);
      const row = buildMovieRow({
        movie_name: `   ${core}   `,
        type: 'follow',
        watch_count: '1',
        release_date: '2020-01-01',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result.kind).toBe('watched-movie');
    });

    it('measures the length AFTER trimming: a movie_name whose CORE (post-trim) content exceeds the bound stays "invalid" even though it is padded with whitespace', () => {
      // Arrange — MAX_MOVIE_NAME_LENGTH + 1 core characters (still too long
      // once trimmed), padded with extra whitespace on both sides.
      const core = 'D'.repeat(MAX_MOVIE_NAME_LENGTH + 1);
      const row = buildMovieRow({
        movie_name: `   ${core}   `,
        type: 'follow',
        watch_count: '1',
        release_date: '2020-01-01',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result.kind).toBe('invalid');
    });

    it('normal-length movie_name (well under the bound) is unaffected — non-regression', () => {
      // Arrange
      const row = buildMovieRow({
        movie_name: 'A Perfectly Normal Movie Title',
        type: 'follow',
        watch_count: '2',
        release_date: '2018-04-04',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toEqual({
        kind: 'watched-movie',
        rowNumber: 2,
        movieName: 'A Perfectly Normal Movie Title',
        releaseYear: 2018,
        watchCount: 2,
        movieType: 'follow', // RED: parser does not populate movieType yet
      });
    });

    it('a type=list row keeps "ignored" (LIST_ROW_REASON), NOT "invalid", even when its movie_name is oversized — the list check takes priority over the length guard', () => {
      // Arrange
      const row = buildMovieRow({
        movie_name: 'E'.repeat(MAX_MOVIE_NAME_LENGTH + 1),
        type: 'list',
        watch_count: '1',
        release_date: '2020-01-01',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toEqual({ kind: 'ignored', rowNumber: 2, reason: LIST_ROW_REASON });
    });
  });

  describe('movieType field (RED — bug fix: real movie status signal, replaces watch_count)', () => {
    it("returns movieType:'watch' for a type=watch row — the movie was genuinely watched (has a watch_date_range_key in a real export)", () => {
      // Arrange
      const row = buildMovieRow({
        movie_name: 'A Movie The User Actually Watched',
        type: 'watch',
        watch_count: '',
        release_date: '2020-01-01',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toEqual({
        kind: 'watched-movie',
        rowNumber: 2,
        movieName: 'A Movie The User Actually Watched',
        releaseYear: 2020,
        watchCount: 0,
        movieType: 'watch',
      });
    });

    it("returns movieType:'towatch' for a type=towatch row — an explicit watchlist entry", () => {
      // Arrange
      const row = buildMovieRow({
        movie_name: 'A Movie On The Watchlist',
        type: 'towatch',
        release_date: '2021-06-15',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toMatchObject({
        kind: 'watched-movie',
        movieName: 'A Movie On The Watchlist',
        movieType: 'towatch',
      });
    });

    it("returns movieType:'follow' for a type=follow row — PRODUCT DECISION: no watch-date signal, must not be conflated with 'watch'", () => {
      // Arrange
      const row = buildMovieRow({
        movie_name: 'A Followed Movie',
        type: 'follow',
        release_date: '2019-03-03',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toMatchObject({
        kind: 'watched-movie',
        movieName: 'A Followed Movie',
        movieType: 'follow',
      });
    });

    it('returns movieType:"" (empty string) when the type column is empty (defensive default, still a valid watched-movie item)', () => {
      // Arrange
      const row = buildMovieRow({
        movie_name: 'A Movie With No Type At All',
        type: '',
        release_date: '2022-02-02',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toMatchObject({
        kind: 'watched-movie',
        movieName: 'A Movie With No Type At All',
        movieType: '',
      });
    });

    it('passes through an unrecognized future type value verbatim (post-trim) — parseMovieRow never validates/enumerates type, that is mapTvTimeMovieToTrackStatus\'s job', () => {
      // Arrange
      const row = buildMovieRow({
        movie_name: 'A Movie With A Future Unknown Type',
        type: 'rewatching',
        release_date: '2023-07-07',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toMatchObject({
        kind: 'watched-movie',
        movieName: 'A Movie With A Future Unknown Type',
        movieType: 'rewatching',
      });
    });

    it('trims surrounding whitespace from the raw type column value before assigning movieType', () => {
      // Arrange
      const row = buildMovieRow({
        movie_name: 'A Movie With A Padded Type Column',
        type: '  watch  ',
        release_date: '2020-05-05',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toMatchObject({
        kind: 'watched-movie',
        movieName: 'A Movie With A Padded Type Column',
        movieType: 'watch',
      });
    });

    it('a type=watch row with watch_count empty (the REAL shape of a real export row) still yields movieType:\'watch\' — watch_count is no longer load-bearing for the status decision', () => {
      // Arrange — mirrors the real tracking-prod-records.csv shape: watch_count
      // is ALWAYS blank in a real export, even on genuinely-watched rows.
      const row = buildMovieRow({
        movie_name: 'Real-Shaped Watched Movie Row',
        type: 'watch',
        watch_count: '',
        release_date: '2020-09-09',
      });

      // Act
      const result = parseMovieRow(row);

      // Assert
      expect(result).toEqual({
        kind: 'watched-movie',
        rowNumber: 2,
        movieName: 'Real-Shaped Watched Movie Row',
        releaseYear: 2020,
        watchCount: 0,
        movieType: 'watch',
      });
    });
  });
});

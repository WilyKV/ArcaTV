import { describe, expect, it } from '@jest/globals';
import { MAX_LIST_NAME_LENGTH } from '@bingelog/shared';

import { parseGoMapArray, parseListsRow } from './lists.parser.js';

/**
 * Pure domain parser — no I/O. Parses `lists-prod-lists.csv` rows
 * (docs/import-schema.md §3.9), TV Time's most fragile export file: a
 * hand-rolled Go `fmt.Sprint(map[...])` serialization with NO formal
 * grammar, embedded in TWO different columns depending on the row's
 * purpose (see the real-data findings below — the ⚠️ marked items below
 * genuinely contradict this tranche's original hypothesis and were
 * confirmed against the real, anonymized-in-place sample file at
 * `data/export/lists-prod-lists.csv`, 4 lines total incl. header).
 *
 * ================================================================
 * NOTE FOR THE GREEN-PHASE DEVELOPER — READ FULLY BEFORE IMPLEMENTING
 * ================================================================
 *
 * FILES TO CREATE (production, `src/`):
 *   1. `apps/api/src/import/domain/parsing/tvdb-artwork-url.ts`
 *      -> `extractTvdbRefFromArtworkUrl` — see its own spec file's header
 *         NOTE for the full contract. Already RED-specified independently;
 *         `lists.parser.ts` is expected to *import and reuse* it, not
 *         reimplement URL parsing.
 *   2. `apps/api/src/import/domain/parsing/lists.parser.ts`
 *      -> `parseGoMapArray` and `parseListsRow`, contracts below.
 *
 * FILES TO EDIT (production, small additions, do NOT restructure them):
 *   3. `apps/api/src/import/domain/model/import-item.ts`
 *      Add ONE new variant to the `ImportItem` union:
 *        | {
 *            kind: 'list-collection';
 *            rowNumber: number;
 *            lists: Array<{
 *              name: string;
 *              items: Array<{ mediaType: 'show' | 'movie'; tvdbId: number }>;
 *            }>;
 *          }
 *      (Consider reusing `ListItemMediaType` from `@bingelog/shared`
 *      (`packages/shared/src/contracts/lists.contract.ts`) for the
 *      `mediaType` field's type instead of a hand-rolled literal union —
 *      structurally identical, `z.enum(['show', 'movie'])`.)
 *   4. `apps/api/src/import/domain/parsing/source-format.ts`
 *      Add, alongside the other *_FILE_NAME constants:
 *        export const LISTS_FILE_NAME = 'lists-prod-lists.csv';
 *      (No new test enforces this in isolation — the existing project
 *      convention, confirmed by grepping every other *_FILE_NAME constant
 *      in this file, is that they are NOT unit-tested standalone; they're
 *      consumed by `ProcessImportJobUseCase`'s dispatch switch, which is
 *      the NEXT tranche, out of scope here. `zip-archive.reader.ts`
 *      already whitelists `'lists-prod-lists.csv'` in `RELEVANT_FILE_NAMES`
 *      — nothing to change there.)
 *
 * DO NOT TOUCH: `ProcessImportJobUseCase` (orchestrator, next tranche),
 * any writer/repository/resolver (next tranche — TVDB->TMDB resolution and
 * DB persistence are explicitly deferred; this tranche is parsing only,
 * which is why items below carry a raw `tvdbId`, not a `tmdbId` — compare
 * `addListItemSchema` in `lists.contract.ts`, which expects `tmdbId`; the
 * TVDB->TMDB mapping is the next sub-tranche's job, not this one's).
 *
 * ----------------------------------------------------------------
 * ⚠️ KEY REAL-DATA FINDING #1 — TWO DIFFERENT ROW SHAPES, NOT ONE
 * ----------------------------------------------------------------
 * The original task hypothesis was "one Go-map-array column, one entry per
 * list ITEM, each item carrying artwork URLs". The real 3-data-row sample
 * shows this file actually mixes TWO structurally different row shapes
 * under the SAME header (`lists,user_id,s_key,created_at,type,objects,
 * description,is_public,name,ordering`):
 *
 *   (A) "collection" meta-row (`s_key === 'collection'`, `type` column
 *       BLANK, `objects` column BLANK): the FIRST column, `lists`, holds
 *       `[map[...] map[...]]` — an array where each map is a whole NAMED
 *       LIST with its OWN embedded `name`, `posters`, `fanart` (arrays of
 *       artwork URLs), `type:list`, `s_key`, etc. THIS is the shape that
 *       actually matches the task's "items via artwork URL" hypothesis —
 *       just one column to the left of where it was expected, and one
 *       nesting level up (per-LIST metadata, not per-ITEM).
 *
 *   (B) "list" row (`type === 'list'`, `lists` column BLANK): the `objects`
 *       column holds `[map[...] map[...]]` too, but here each map is one
 *       list ITEM: `map[created_at:... type:movie uuid:<TV-Time-uuid>]` for
 *       a movie, or `map[created_at:... id:<n> type:series]` for a show.
 *       NO artwork URLs appear here at all in the real sample. Movie items
 *       carry only TV Time's own internal `uuid` (NOT a TVDB id — cannot be
 *       resolved by this parser, see finding #2). Series items carry a bare
 *       numeric `id` that IS directly a TVDB id — no URL to extract from.
 *
 * `parseListsRow` MUST dispatch on which column is populated:
 *   - `columns.lists` non-blank (after trim)  -> path (A), see below.
 *   - else `columns.type === 'list'` AND `columns.objects` non-blank
 *                                              -> path (B), see below.
 *   - else                                     -> `ignored`.
 * `columns.lists` non-blank ALWAYS wins and is NEVER treated as a
 * fall-through to path (B) even if it turns out unparsable (deterministic
 * dispatch, no silent double-processing of one row).
 *
 * PATH (A) — `columns.lists` column, one `list-collection.lists[]` entry
 * PER NAMED map found:
 *   - Parse with `parseGoMapArray`. Not parseable -> `ignored`.
 *   - Per map: `name` field blank/absent -> THAT map is dropped from the
 *     result (not the whole row) — mirrors the task's "ignore a nameless
 *     list" recommendation, applied at the individual list-map grain here
 *     since path (A) can genuinely contain several lists in one row.
 *     If EVERY map in the array ends up nameless -> whole row `ignored`.
 *   - Per map: items = dedup-by-`(mediaType, tvdbId)` result of running
 *     every URL found in that map's `fanart` and `posters` array fields
 *     (in that field order, left-to-right within each) through
 *     `extractTvdbRefFromArtworkUrl`, dropping non-matches. A map with NO
 *     resolvable URLs at all still produces a list entry with `items: []`
 *     (best-effort — the list is real, just has no known items).
 *   - `is_public`/`description`/`s_key`/`type`/`created_at`/`updated_at`/
 *     `user_id` fields on the map are read by `parseGoMapArray` (it doesn't
 *     know which keys matter) but IGNORED by `parseListsRow` — `is_public`
 *     in particular is NEVER consumed here (forced `false` at write time,
 *     per the task brief; out of this parser's scope entirely).
 *
 * PATH (B) — `columns.type === 'list'`, `columns.objects` column:
 *   - `name` = `columns.name` if non-blank (trimmed); else fall back to
 *     `columns.s_key` if non-blank; else the row is `ignored`.
 *     ⚠️ DEVIATION FROM THE TASK'S "recommended" default (plain "ignore a
 *     nameless list"): real row 4 (`s_key: 'favorite-series'`) has a BLANK
 *     `name` column yet is TV Time's genuine default "favorite series"
 *     list with 8 real items — outright ignoring it would silently drop a
 *     real list, which conflicts with CLAUDE.md priority #1 ("fiabilité de
 *     l'import"). The `s_key` fallback is a deliberate, documented
 *     correction; only ignore when BOTH `name` and `s_key` are blank.
 *   - `name` longer than `MAX_LIST_NAME_LENGTH` (100, reused from
 *     `@bingelog/shared`'s `lists.contract.ts` — do NOT redeclare a local
 *     constant, mirrors `movie.parser.ts` reusing `MAX_SEARCH_QUERY_LENGTH`)
 *     is truncated to that length (hard slice, no ellipsis), never rejected
 *     — tolerant by design, this is best-effort per docs/import-schema.md
 *     §3.9 ("non critique pour M1").
 *   - `objects` not parseable via `parseGoMapArray` -> `ignored`.
 *   - Per item map (dedup by `(mediaType, tvdbId)` across the whole list,
 *     same as path A):
 *     - `type` is `'series'` OR `'show'` (tolerate both spellings) AND a
 *       bare numeric `id` field is present -> `{ mediaType: 'show',
 *       tvdbId: Number(id) }`. This is the ONLY id-shaped fallback
 *       supported; see finding #2 for why movies don't get one too.
 *     - else if the map has `posters`/`fanart` URL-array fields (not seen
 *       in the real per-item sample, but supported defensively in case a
 *       different export variant nests them here) -> resolve via
 *       `extractTvdbRefFromArtworkUrl` same as path (A).
 *     - else -> item omitted (best-effort, never throws, never surfaces
 *       as `invalid`).
 *   - Result: `list-collection` with exactly ONE entry in `lists` (path B
 *     is structurally one-row-one-list; the array shape is kept only for
 *     type symmetry with path A, and because `list-collection` is a single
 *     `ImportItem` kind shared by both paths).
 *
 * ----------------------------------------------------------------
 * ⚠️ KEY REAL-DATA FINDING #2 — movie list items are NOT resolvable here
 * ----------------------------------------------------------------
 * Real row 3 ("Favorite Movies" list row, path B) has 3 items, each ONLY
 * `type:movie uuid:<TV-Time-internal-uuid>`. That uuid is TV Time's own
 * primary key, NOT a TVDB id — there is nothing in this row to resolve it
 * with. `parseListsRow` on this real row therefore produces
 * `items: []` for a list that visibly has 3 real movies — a KNOWN,
 * ACCEPTED GAP for this parsing-only tranche (the SAME 3 movies ARE
 * resolvable via path A's row 2 "collection" meta-row, which duplicates
 * this list's content with real artwork URLs — see the "duplicate lists
 * across rows" note below). Do not attempt to bridge `uuid` -> `tvdbId` in
 * this tranche; there is no data here to do it with reliably.
 *
 * A bare numeric `id` on a `type:movie` item (hypothetically) is NOT given
 * the same treatment as the `type:series` id fallback — no real sample
 * shows this, and guessing it means `tvdbId` risks silently wrong ids. If
 * such an item is ever seen, it is simply omitted, same as a uuid-only one.
 *
 * ----------------------------------------------------------------
 * ⚠️ KEY REAL-DATA FINDING #3 — `parseGoMap` (existing) is UNSAFE for this
 * file; do not reuse it as-is
 * ----------------------------------------------------------------
 * `go-map.parser.ts`'s existing `parseGoMap` does a flat whitespace-split
 * over ONE `map[...]` and assumes every space-separated token is its own
 * `key:value` pair. Fed this file's real content it would SILENTLY
 * corrupt data without throwing:
 *   - `fanart:[url1 url2 url3]` (bracketed, space-separated array value)
 *     would explode into several garbage/dropped tokens instead of one
 *     `fanart` array field.
 *   - `name:Favorite Movies` (an UNBRACKETED value that itself contains a
 *     space — Go's default map-to-string formatting does not quote or
 *     escape string values) would truncate to `name: 'Favorite'`, silently
 *     dropping " Movies" as an unmatched, colon-less token.
 * `parseGoMapArray` (new, see contract below) MUST NOT have either bug —
 * pin this down with the "Favorite Movies" (untruncated) and
 * `fanart`/`posters` array-field tests below, both taken from the REAL
 * row 2 value. Suggested approach (not mandatory, just what the tests
 * below are compatible with): tokenize the array/map content bracket-depth
 * aware (never split inside an open `[`), and treat a depth-0 token as
 * starting a NEW key only if it matches `^[a-zA-Z_][a-zA-Z0-9_]*:` — a
 * depth-0 token that doesn't match that shape is a continuation of the
 * PREVIOUS key's value (space-joined onto it). This exploits the fact Go
 * map keys are always simple identifiers.
 *
 * ----------------------------------------------------------------
 * `parseGoMapArray` contract (new pure helper, exported from
 * `lists.parser.ts` — NOT added to `go-map.parser.ts`, which stays scoped
 * to the flat single-map case per its own doc comment):
 *
 *   function parseGoMapArray(
 *     raw: string,
 *   ): Array<Record<string, string | string[]>> | null
 *
 *   - Input shape: `[map[k:v ...] map[k:v ...] ...]` (outer `[...]`
 *     wrapping zero or more `map[...]` chunks, each itself in the flat
 *     `parseGoMap` grammar EXCEPT some values may be bracketed
 *     `key:[v1 v2 v3]` arrays instead of scalar `key:value`).
 *   - `[]` (empty array, no `map[...]` chunks) -> `[]`, not `null`.
 *   - Structurally broken input (missing outer brackets, unbalanced
 *     brackets, not starting with `[`, empty string, unrelated text)
 *     -> `null`. Never throws.
 *
 * ----------------------------------------------------------------
 * "Duplicate lists across rows" — explicitly OUT OF SCOPE here
 * ----------------------------------------------------------------
 * Because path (A) (row 2) and path (B) (row 3) both independently
 * describe a "Favorite Movies" list (with DIFFERENT item counts — 3 vs 0,
 * see finding #2), `parseListsRow` called once per row will legitimately
 * emit TWO `list-collection` results that both claim the name
 * "Favorite Movies". Reconciling/merging same-named lists across rows is
 * explicitly deferred to the next sub-tranche (orchestrator + writer) —
 * this parser is intentionally per-row and pure, it does not see the rest
 * of the file.
 * ================================================================
 */

type ListsRowColumns = {
  lists: string;
  user_id: string;
  s_key: string;
  created_at: string;
  type: string;
  objects: string;
  description: string;
  is_public: string;
  name: string;
  ordering: string;
};

function buildRow(overrides: Partial<ListsRowColumns>, rowNumber = 1) {
  const columns: ListsRowColumns = {
    lists: '',
    user_id: '61668359',
    s_key: '',
    created_at: '',
    type: '',
    objects: '',
    description: '',
    is_public: '',
    name: '',
    ordering: '',
    ...overrides,
  };
  return { rowNumber, columns };
}

// Verbatim from data/export/lists-prod-lists.csv, row 2 (`s_key: collection`)
const REAL_COLLECTION_LISTS_VALUE =
  '[map[created_at:1.658801606e+09 description:<nil> fanart:[https://artworks.thetvdb.com/banners/movies/132598/backgrounds/5f1255d1ac64b.jpg https://artworks.thetvdb.com/banners/movies/9940/backgrounds/9940.jpg https://artworks.thetvdb.com/banners/movies/8101/backgrounds/8101.jpg] is_public:false name:Favorite Movies posters:[https://artworks.thetvdb.com/banners/v4/movie/132598/posters/64b79d6e0aac2.jpg https://artworks.thetvdb.com/banners/movies/9940/posters/9940.jpg https://artworks.thetvdb.com/banners/v4/movie/8101/posters/649340720e2cc.jpg] s_key:favorite-movies type:list updated_at:1.658801606e+09 user_id:6.1668359e+07]]';

// Verbatim from data/export/lists-prod-lists.csv, row 3 (`s_key: favorite-movies`)
const REAL_FAVORITE_MOVIES_OBJECTS_VALUE =
  '[map[created_at:1.658801606e+09 type:movie uuid:641581e7-091f-41c7-bca3-b07ac46fd249] map[created_at:1.68252275e+09 type:movie uuid:4d139f8e-efa3-415c-9027-7173fab4d40b] map[created_at:1.682522762e+09 type:movie uuid:0610b1dd-a24e-4106-9bf2-26d76a4f2c3b]]';

// Verbatim from data/export/lists-prod-lists.csv, row 4 (`s_key: favorite-series`)
const REAL_FAVORITE_SERIES_OBJECTS_VALUE =
  '[map[created_at:1.658801549e+09 id:79175 type:series] map[created_at:1.658801566e+09 id:349272 type:series] map[created_at:1.658801575e+09 id:328634 type:series] map[created_at:1.65880159e+09 id:73255 type:series] map[created_at:1.658801627e+09 id:295648 type:series] map[created_at:1.660438888e+09 id:248742 type:series] map[created_at:1.660438888e+09 id:269586 type:series] map[created_at:1.660438919e+09 id:83602 type:series]]';

describe('parseGoMapArray', () => {
  it('should parse an array of flat maps into an array of records', () => {
    const raw = '[map[created_at:1.658801606e+09 type:movie uuid:aaa] map[created_at:1.68252275e+09 type:movie uuid:bbb]]';

    const result = parseGoMapArray(raw);

    expect(result).toEqual([
      { created_at: '1.658801606e+09', type: 'movie', uuid: 'aaa' },
      { created_at: '1.68252275e+09', type: 'movie', uuid: 'bbb' },
    ]);
  });

  it('should parse the real row-3 (favorite-movies) objects value into 3 item records', () => {
    const result = parseGoMapArray(REAL_FAVORITE_MOVIES_OBJECTS_VALUE);

    expect(result).toEqual([
      { created_at: '1.658801606e+09', type: 'movie', uuid: '641581e7-091f-41c7-bca3-b07ac46fd249' },
      { created_at: '1.68252275e+09', type: 'movie', uuid: '4d139f8e-efa3-415c-9027-7173fab4d40b' },
      { created_at: '1.682522762e+09', type: 'movie', uuid: '0610b1dd-a24e-4106-9bf2-26d76a4f2c3b' },
    ]);
  });

  it('should parse the real row-4 (favorite-series) objects value into 8 item records', () => {
    const result = parseGoMapArray(REAL_FAVORITE_SERIES_OBJECTS_VALUE);

    expect(result).not.toBeNull();
    expect(result).toHaveLength(8);
    expect(result?.[0]).toEqual({ created_at: '1.658801549e+09', id: '79175', type: 'series' });
    expect(result?.[7]).toEqual({ created_at: '1.660438919e+09', id: '83602', type: 'series' });
  });

  it('should parse the real row-2 (collection) lists value, keeping fanart/posters as string arrays and NOT truncating the unbracketed "Favorite Movies" name', () => {
    const result = parseGoMapArray(REAL_COLLECTION_LISTS_VALUE);

    expect(result).toEqual([
      {
        created_at: '1.658801606e+09',
        description: '<nil>',
        fanart: [
          'https://artworks.thetvdb.com/banners/movies/132598/backgrounds/5f1255d1ac64b.jpg',
          'https://artworks.thetvdb.com/banners/movies/9940/backgrounds/9940.jpg',
          'https://artworks.thetvdb.com/banners/movies/8101/backgrounds/8101.jpg',
        ],
        is_public: 'false',
        name: 'Favorite Movies',
        posters: [
          'https://artworks.thetvdb.com/banners/v4/movie/132598/posters/64b79d6e0aac2.jpg',
          'https://artworks.thetvdb.com/banners/movies/9940/posters/9940.jpg',
          'https://artworks.thetvdb.com/banners/v4/movie/8101/posters/649340720e2cc.jpg',
        ],
        s_key: 'favorite-movies',
        type: 'list',
        updated_at: '1.658801606e+09',
        user_id: '6.1668359e+07',
      },
    ]);
  });

  it('should return an empty array (not null) for an empty "[]"', () => {
    expect(parseGoMapArray('[]')).toEqual([]);
  });

  it('should return null for structurally broken input', () => {
    expect(parseGoMapArray('')).toBeNull();
    expect(parseGoMapArray('map[key:value]')).toBeNull();
    expect(parseGoMapArray('[map[key:value]')).toBeNull();
    expect(parseGoMapArray('not an array at all')).toBeNull();
  });

  it('should never throw on adversarial/corrupted input', () => {
    const adversarialInputs = [
      '[',
      ']',
      '[]]',
      '[[]]',
      '[map[]]',
      '[map[key:[unterminated]',
      '[map[name:Only One Word]]',
      '   ',
    ];

    for (const input of adversarialInputs) {
      expect(() => parseGoMapArray(input)).not.toThrow();
    }
  });
});

describe('parseListsRow', () => {
  describe('path A — "lists" column (collection-style row, real row-2 shape)', () => {
    it('should extract one named list with deduplicated items from the real row-2 collection value', () => {
      const row = buildRow({ lists: REAL_COLLECTION_LISTS_VALUE, user_id: '61668359', s_key: 'collection' }, 2);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 2,
        lists: [
          {
            name: 'Favorite Movies',
            items: [
              { mediaType: 'movie', tvdbId: 132598 },
              { mediaType: 'movie', tvdbId: 9940 },
              { mediaType: 'movie', tvdbId: 8101 },
            ],
          },
        ],
      });
    });

    it('should produce multiple "lists" entries when the lists column contains several named list-maps', () => {
      const raw =
        '[map[name:Comedies posters:[https://artworks.thetvdb.com/banners/v4/movie/111/posters/a.jpg] type:list] map[name:Dramas posters:[https://artworks.thetvdb.com/banners/v4/series/222/posters/b.jpg] type:list]]';
      const row = buildRow({ lists: raw }, 5);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 5,
        lists: [
          { name: 'Comedies', items: [{ mediaType: 'movie', tvdbId: 111 }] },
          { name: 'Dramas', items: [{ mediaType: 'show', tvdbId: 222 }] },
        ],
      });
    });

    it('should drop an individual nameless list-map but keep the other named ones from the same row', () => {
      const raw =
        '[map[posters:[https://artworks.thetvdb.com/banners/v4/movie/111/posters/a.jpg] type:list] map[name:Kept posters:[https://artworks.thetvdb.com/banners/v4/movie/222/posters/b.jpg] type:list]]';
      const row = buildRow({ lists: raw }, 6);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 6,
        lists: [{ name: 'Kept', items: [{ mediaType: 'movie', tvdbId: 222 }] }],
      });
    });

    it('should return "ignored" when every list-map in the lists column is nameless', () => {
      const raw = '[map[posters:[https://artworks.thetvdb.com/banners/v4/movie/111/posters/a.jpg] type:list]]';
      const row = buildRow({ lists: raw }, 7);

      const result = parseListsRow(row);

      expect(result.kind).toBe('ignored');
      if (result.kind === 'ignored') {
        expect(result.rowNumber).toBe(7);
        expect(result.reason.length).toBeGreaterThan(0);
      }
    });

    it('should keep a named list with an empty items array when it has no resolvable artwork URL', () => {
      const raw = '[map[name:Empty Shelf type:list]]';
      const row = buildRow({ lists: raw }, 8);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 8,
        lists: [{ name: 'Empty Shelf', items: [] }],
      });
    });

    it('should return "ignored" when the lists column is present but not a valid Go-map array', () => {
      const row = buildRow({ lists: 'garbage, not a go-map array' }, 9);

      const result = parseListsRow(row);

      expect(result.kind).toBe('ignored');
    });

    it('should ignore the is_public field entirely — identical output whether it is "true" or "false"', () => {
      const rawTrue =
        '[map[is_public:true name:Same posters:[https://artworks.thetvdb.com/banners/v4/movie/111/posters/a.jpg] type:list]]';
      const rawFalse =
        '[map[is_public:false name:Same posters:[https://artworks.thetvdb.com/banners/v4/movie/111/posters/a.jpg] type:list]]';

      const resultTrue = parseListsRow(buildRow({ lists: rawTrue }, 10));
      const resultFalse = parseListsRow(buildRow({ lists: rawFalse }, 11));

      expect(resultTrue.kind).toBe('list-collection');
      expect(resultFalse.kind).toBe('list-collection');
      if (resultTrue.kind === 'list-collection' && resultFalse.kind === 'list-collection') {
        expect(resultTrue.lists).toEqual(resultFalse.lists);
      }
    });
  });

  describe('path B — "objects" column (per-list row, real row-3/row-4 shape)', () => {
    it('should use the "name" column verbatim when non-blank, with real row-3 movie items unresolvable (known M1 gap, see file header finding #2)', () => {
      const row = buildRow(
        {
          objects: REAL_FAVORITE_MOVIES_OBJECTS_VALUE,
          type: 'list',
          s_key: 'favorite-movies',
          name: 'Favorite Movies',
          created_at: '2022-07-26 02:13:26',
          is_public: 'false',
          ordering: '0',
        },
        3,
      );

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 3,
        lists: [{ name: 'Favorite Movies', items: [] }],
      });
    });

    it('should fall back to the "s_key" column when "name" is blank, resolving real row-4 series items via the bare "id" field', () => {
      const row = buildRow(
        {
          objects: REAL_FAVORITE_SERIES_OBJECTS_VALUE,
          type: 'list',
          s_key: 'favorite-series',
          name: '',
          created_at: '2025-04-21 20:00:59',
          is_public: 'false',
          ordering: '0',
        },
        4,
      );

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 4,
        lists: [
          {
            name: 'favorite-series',
            items: [
              { mediaType: 'show', tvdbId: 79175 },
              { mediaType: 'show', tvdbId: 349272 },
              { mediaType: 'show', tvdbId: 328634 },
              { mediaType: 'show', tvdbId: 73255 },
              { mediaType: 'show', tvdbId: 295648 },
              { mediaType: 'show', tvdbId: 248742 },
              { mediaType: 'show', tvdbId: 269586 },
              { mediaType: 'show', tvdbId: 83602 },
            ],
          },
        ],
      });
    });

    it('should tolerate the "show" spelling in addition to "series" for the id fallback', () => {
      const raw = '[map[id:999 type:show]]';
      const row = buildRow({ objects: raw, type: 'list', name: 'Shows' }, 12);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 12,
        lists: [{ name: 'Shows', items: [{ mediaType: 'show', tvdbId: 999 }] }],
      });
    });

    it('should NOT apply the numeric-id fallback to a "movie" item (asymmetric on purpose, see finding #2)', () => {
      const raw = '[map[id:12345 type:movie]]';
      const row = buildRow({ objects: raw, type: 'list', name: 'Movies With A Suspicious Id' }, 13);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 13,
        lists: [{ name: 'Movies With A Suspicious Id', items: [] }],
      });
    });

    it('should resolve an item via posters/fanart URL arrays when present on the item map (defensive support, not seen in real per-item data)', () => {
      const raw = '[map[posters:[https://artworks.thetvdb.com/banners/v4/movie/555/posters/a.jpg] type:movie]]';
      const row = buildRow({ objects: raw, type: 'list', name: 'Custom' }, 14);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 14,
        lists: [{ name: 'Custom', items: [{ mediaType: 'movie', tvdbId: 555 }] }],
      });
    });

    it('should deduplicate items sharing the same (mediaType, tvdbId) within one list', () => {
      const raw = '[map[id:79175 type:series] map[id:79175 type:series]]';
      const row = buildRow({ objects: raw, type: 'list', name: 'Dupes' }, 15);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 15,
        lists: [{ name: 'Dupes', items: [{ mediaType: 'show', tvdbId: 79175 }] }],
      });
    });

    it('should silently omit an item map missing both a usable id and any artwork URL, without throwing', () => {
      const raw = '[map[created_at:1.0e+09 type:movie]]';
      const row = buildRow({ objects: raw, type: 'list', name: 'Sparse' }, 16);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'list-collection',
        rowNumber: 16,
        lists: [{ name: 'Sparse', items: [] }],
      });
    });

    it('should return "ignored" when both "name" and "s_key" are blank', () => {
      const row = buildRow({ objects: '[map[id:1 type:series]]', type: 'list', name: '', s_key: '' }, 17);

      const result = parseListsRow(row);

      expect(result.kind).toBe('ignored');
      if (result.kind === 'ignored') {
        expect(result.rowNumber).toBe(17);
      }
    });

    it('should return "ignored" when the objects column is empty', () => {
      const row = buildRow({ objects: '', type: 'list', name: 'No Objects' }, 18);

      const result = parseListsRow(row);

      expect(result.kind).toBe('ignored');
    });

    it('should return "ignored" when the objects column is not a valid Go-map array', () => {
      const row = buildRow({ objects: 'not a go-map array', type: 'list', name: 'Broken' }, 19);

      const result = parseListsRow(row);

      expect(result.kind).toBe('ignored');
    });

    it('should truncate a "name" longer than MAX_LIST_NAME_LENGTH rather than rejecting the row', () => {
      const longName = 'x'.repeat(MAX_LIST_NAME_LENGTH + 50);
      const row = buildRow({ objects: '[map[id:1 type:series]]', type: 'list', name: longName }, 20);

      const result = parseListsRow(row);

      expect(result.kind).toBe('list-collection');
      if (result.kind === 'list-collection') {
        expect(result.lists[0]?.name).toBe('x'.repeat(MAX_LIST_NAME_LENGTH));
        expect(result.lists[0]?.name.length).toBe(MAX_LIST_NAME_LENGTH);
      }
    });
  });

  describe('rows that are neither shape', () => {
    it('should return "ignored" for a row with both "lists" and "objects" blank', () => {
      const row = buildRow({}, 21);

      const result = parseListsRow(row);

      expect(result).toEqual({
        kind: 'ignored',
        rowNumber: 21,
        reason: expect.any(String),
      });
    });

    it('should return "ignored" for a row where type is not "list" and lists column is blank, even if objects happens to be populated', () => {
      const row = buildRow({ type: 'something-else', objects: '[map[id:1 type:series]]', name: 'Odd' }, 22);

      const result = parseListsRow(row);

      expect(result.kind).toBe('ignored');
    });

    it('should never throw for adversarial column values', () => {
      const adversarialRows = [
        buildRow({ lists: '   ', objects: '   ', type: 'list' }, 23),
        buildRow({ lists: '[map[', type: '' }, 24),
        buildRow({ objects: '[map[', type: 'list', name: 'Broken' }, 25),
      ];

      for (const row of adversarialRows) {
        expect(() => parseListsRow(row)).not.toThrow();
      }
    });
  });
});

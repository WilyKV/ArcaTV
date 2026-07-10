import { MAX_LIST_NAME_LENGTH } from '@bingelog/shared';

import type { ImportItem } from '../model/import-item.js';
import { extractTvdbRefFromArtworkUrl } from './tvdb-artwork-url.js';

/**
 * Pure domain parser — no I/O. Parses `lists-prod-lists.csv` rows
 * (docs/import-schema.md §3.9), a hand-rolled Go `fmt.Sprint(map[...])`
 * serialization with no formal grammar, spread across TWO structurally
 * different row shapes under the same header — see this file's spec for the
 * full real-data rationale:
 *
 *   Path A ("collection" meta-row): the `lists` column holds
 *     `[map[...] map[...]]`, each map a whole NAMED list with its own
 *     embedded `name` and `posters`/`fanart` artwork-URL arrays.
 *   Path B ("list" row): the `objects` column holds `[map[...] map[...]]`,
 *     each map one list ITEM — a movie (`uuid`, not resolvable here) or a
 *     show (bare numeric `id`, directly a TVDB id).
 *
 * `parseGoMapArray` is the shared bracket-depth-aware building block both
 * paths use to turn a `[map[...] ...]` string into an array of records —
 * unlike `go-map.parser.ts`'s flat `parseGoMap`, it tolerates bracketed
 * array values (`fanart:[url1 url2]`) and unbracketed multi-word scalar
 * values (`name:Favorite Movies`) without corrupting either.
 */

type ListItem = { mediaType: 'show' | 'movie'; tvdbId: number };
type GoMapValue = string | string[];
type GoMapRecord = Record<string, GoMapValue>;

const KEY_TOKEN_PATTERN = /^([a-zA-Z_][a-zA-Z0-9_]*):(.*)$/;

const IGNORED_NEITHER_COLUMN_REASON =
  'lists row has neither a "lists" collection value nor a "list" objects value';
const IGNORED_UNPARSABLE_LISTS_REASON = 'lists row "lists" column is not a valid Go-map array';
const IGNORED_ALL_NAMELESS_REASON = 'every list-map in the "lists" column is nameless';
const IGNORED_UNPARSABLE_OBJECTS_REASON = 'lists row "objects" column is not a valid Go-map array';
const IGNORED_NO_NAME_REASON = 'lists row has neither a "name" nor a "s_key" to use as the list name';

// ---------------------------------------------------------------------------
// parseGoMapArray — bracket-depth-aware `[map[...] map[...]]` parser.
// ---------------------------------------------------------------------------

/** Finds the index of the `]` matching the `[` at `openIndex`, or -1 if unbalanced. */
function findMatchingBracket(source: string, openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    if (source[index] === '[') {
      depth += 1;
    } else if (source[index] === ']') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

/** Splits `content` on whitespace, never splitting inside an open `[...]`. */
function splitDepthAware(content: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let depth = 0;
  for (const char of content) {
    if (char === '[') {
      depth += 1;
    } else if (char === ']') {
      depth = Math.max(0, depth - 1);
    } else if (/\s/.test(char) && depth === 0) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += char;
  }
  if (current !== '') {
    tokens.push(current);
  }
  return tokens;
}

function parseScalarOrArrayValue(rest: string): GoMapValue {
  if (rest.startsWith('[') && rest.endsWith(']')) {
    const inner = rest.slice(1, -1).trim();
    return inner === '' ? [] : inner.split(/\s+/);
  }
  return rest;
}

/** Parses the flat `k1:v1 k2:[v2 v3] k4:multi word` body of one `map[...]` chunk. */
function parseMapContent(content: string): GoMapRecord | null {
  const trimmed = content.trim();
  if (trimmed === '') {
    return {};
  }

  const result: GoMapRecord = {};
  let currentKey: string | null = null;
  for (const token of splitDepthAware(trimmed)) {
    const match = KEY_TOKEN_PATTERN.exec(token);
    const key = match?.[1];
    const rest = match?.[2];
    if (key !== undefined && rest !== undefined) {
      currentKey = key;
      result[key] = parseScalarOrArrayValue(rest);
      continue;
    }
    if (currentKey === null) {
      return null;
    }
    // Continuation of the previous key's unbracketed, space-containing value
    // (e.g. `name:Favorite Movies`). Only scalar values can be continued —
    // an array value is already fully consumed as one depth-aware token.
    const existing = result[currentKey];
    if (typeof existing === 'string') {
      result[currentKey] = `${existing} ${token}`;
    }
  }
  return result;
}

/**
 * Parses a `[map[k:v ...] map[k:v ...] ...]` string into an array of
 * records, or `null` for structurally broken input. `[]` -> `[]`. Never
 * throws. See this file's spec for the full contract and real-data samples.
 */
export function parseGoMapArray(raw: string): GoMapRecord[] | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    return null;
  }

  const outerClose = findMatchingBracket(trimmed, 0);
  if (outerClose !== trimmed.length - 1) {
    return null;
  }

  const inner = trimmed.slice(1, -1).trim();
  if (inner === '') {
    return [];
  }

  const maps: GoMapRecord[] = [];
  let index = 0;
  while (index < inner.length) {
    while (index < inner.length && /\s/.test(inner[index] ?? '')) {
      index += 1;
    }
    if (index >= inner.length) {
      break;
    }
    if (!inner.startsWith('map[', index)) {
      return null;
    }
    const openBracketIndex = index + 3;
    const closeBracketIndex = findMatchingBracket(inner, openBracketIndex);
    if (closeBracketIndex === -1) {
      return null;
    }
    const mapContent = parseMapContent(inner.slice(openBracketIndex + 1, closeBracketIndex));
    if (mapContent === null) {
      return null;
    }
    maps.push(mapContent);
    index = closeBracketIndex + 1;
  }
  return maps;
}

// ---------------------------------------------------------------------------
// parseListsRow — dual-path row dispatcher.
// ---------------------------------------------------------------------------

export interface ListsRow {
  rowNumber: number;
  columns: Record<string, string>;
}

function column(row: ListsRow, name: string): string {
  return row.columns[name] ?? '';
}

function truncateName(name: string): string {
  return name.length > MAX_LIST_NAME_LENGTH ? name.slice(0, MAX_LIST_NAME_LENGTH) : name;
}

function dedupeItems(items: ListItem[]): ListItem[] {
  const seen = new Set<string>();
  const result: ListItem[] = [];
  for (const item of items) {
    const key = `${item.mediaType}:${item.tvdbId}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

/** Resolves every artwork URL in `map.fanart`/`map.posters` (in that order) to a `ListItem`. */
function extractUrlItems(map: GoMapRecord): ListItem[] {
  const items: ListItem[] = [];
  for (const field of ['fanart', 'posters'] as const) {
    const value = map[field];
    if (!Array.isArray(value)) {
      continue;
    }
    for (const url of value) {
      const ref = extractTvdbRefFromArtworkUrl(url);
      if (ref !== null) {
        items.push(ref);
      }
    }
  }
  return items;
}

function readStringField(map: GoMapRecord, key: string): string {
  const value = map[key];
  return typeof value === 'string' ? value : '';
}

function parseListsRowPathA(row: ListsRow, rawLists: string): ImportItem {
  const maps = parseGoMapArray(rawLists);
  if (maps === null) {
    return { kind: 'ignored', rowNumber: row.rowNumber, reason: IGNORED_UNPARSABLE_LISTS_REASON };
  }

  const lists: Array<{ name: string; items: ListItem[] }> = [];
  for (const map of maps) {
    const name = readStringField(map, 'name').trim();
    if (name === '') {
      continue;
    }
    lists.push({ name: truncateName(name), items: dedupeItems(extractUrlItems(map)) });
  }

  if (lists.length === 0) {
    return { kind: 'ignored', rowNumber: row.rowNumber, reason: IGNORED_ALL_NAMELESS_REASON };
  }
  return { kind: 'list-collection', rowNumber: row.rowNumber, lists };
}

/** Resolves one path-B item map to zero or one `ListItem`s (bare series id, or artwork URLs). */
function resolvePathBItems(map: GoMapRecord): ListItem[] {
  const type = readStringField(map, 'type');
  const id = readStringField(map, 'id');
  if ((type === 'series' || type === 'show') && /^\d+$/.test(id)) {
    return [{ mediaType: 'show', tvdbId: Number(id) }];
  }
  return extractUrlItems(map);
}

function parseListsRowPathB(row: ListsRow, name: string, rawObjects: string): ImportItem {
  const maps = parseGoMapArray(rawObjects);
  if (maps === null) {
    return { kind: 'ignored', rowNumber: row.rowNumber, reason: IGNORED_UNPARSABLE_OBJECTS_REASON };
  }

  const items = dedupeItems(maps.flatMap(resolvePathBItems));
  return {
    kind: 'list-collection',
    rowNumber: row.rowNumber,
    lists: [{ name: truncateName(name), items }],
  };
}

function resolvePathBName(row: ListsRow): string | null {
  const name = column(row, 'name').trim();
  if (name !== '') {
    return name;
  }
  const sKey = column(row, 's_key').trim();
  return sKey !== '' ? sKey : null;
}

/** Discriminates one `lists-prod-lists.csv` row into a normalized `ImportItem`. */
export function parseListsRow(row: ListsRow): ImportItem {
  const listsColumn = column(row, 'lists').trim();
  if (listsColumn !== '') {
    return parseListsRowPathA(row, listsColumn);
  }

  const objectsColumn = column(row, 'objects').trim();
  if (column(row, 'type') === 'list' && objectsColumn !== '') {
    const name = resolvePathBName(row);
    if (name === null) {
      return { kind: 'ignored', rowNumber: row.rowNumber, reason: IGNORED_NO_NAME_REASON };
    }
    return parseListsRowPathB(row, name, objectsColumn);
  }

  return { kind: 'ignored', rowNumber: row.rowNumber, reason: IGNORED_NEITHER_COLUMN_REASON };
}

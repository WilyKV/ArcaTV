export interface ParsedWatchEntry {
  readonly title: string;
  readonly rawTitle: string;
  readonly watchedAt: string | null;
}

export interface WatchHistoryProfile {
  readonly name: string | null;
  readonly entries: readonly ParsedWatchEntry[];
}

export type WatchHistoryFormat = 'netflix' | 'generic';

const EPISODE_SEGMENT = /^(season|saison|part|partie|chapter|chapitre|episode|épisode|volume|book|livre|limited series|miniseries|series|série|collection)\b/i;

function readRows(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');

  for (let index = 0; index < source.length; index += 1) {
    const character = source.charAt(index);
    if (quoted) {
      if (character !== '"') {
        field += character;
      } else if (source.charAt(index + 1) === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = false;
      }
    } else if (character === '"' && field.trim() === '') {
      quoted = true;
      field = '';
    } else if (character === separator || character === '\n') {
      row.push(field.trim());
      field = '';
      if (character === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error('Unclosed CSV field');
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function baseTitle(rawTitle: string): string {
  const segments = rawTitle.split(': ');
  const marker = segments.findIndex((segment, index) => index > 0 && EPISODE_SEGMENT.test(segment.trim()));
  if (marker === 2 && segments[1]?.startsWith(`${segments[0]} `)) return (segments[0] ?? '').trim();
  return (marker > 0 ? segments.slice(0, marker).join(': ') : rawTitle).trim();
}

function isoDate(year: string, month: string, day: string): string | null {
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(date) ? null : date;
}

function parseDate(value: string, french: boolean): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/u.exec(value);
  if (iso) {
    const [, year = '', month = '', day = ''] = iso;
    return isoDate(year, month, day);
  }
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/u.exec(value);
  if (!slash) return null;
  const [, first = '', second = '', year = ''] = slash;
  return isoDate(year.length === 2 ? `20${year}` : year, french ? second : first, french ? first : second);
}

function findColumn(header: readonly string[], names: readonly string[]): number {
  return header.findIndex((value) => names.includes(value));
}

export function parseWatchHistoryCsv(text: string, format: WatchHistoryFormat): WatchHistoryProfile[] {
  const headerLine = text.split(/\r?\n/u, 1)[0] ?? '';
  const separator = headerLine.includes(',') ? ',' : ';';
  const [columns, ...rows] = readRows(text, separator);
  if (columns === undefined) return [];

  const header = columns.map((column) => column.toLowerCase());
  const titleIndex = findColumn(header, ['title', 'titre']);
  const dateIndex = header.indexOf('date');
  const profileIndex = header.indexOf('profile name');
  const startIndex = header.indexOf('start time');
  const supplementalIndex = header.indexOf('supplemental video type');
  const attributesIndex = header.indexOf('attributes');
  const netflixActivity = format === 'netflix' && profileIndex >= 0 && startIndex >= 0 && supplementalIndex >= 0;
  const titleAndDate = header.length === 2 && dateIndex >= 0;
  if (titleIndex < 0 || (!netflixActivity && !titleAndDate)) {
    throw new Error('Unsupported viewing history header');
  }

  const profiles = new Map<string | null, Map<string, ParsedWatchEntry>>();
  for (const row of rows) {
    if (row.length !== header.length) continue;
    const name = netflixActivity ? row[profileIndex] ?? '' : null;
    if (name === '' || (netflixActivity && (row[supplementalIndex] || row[attributesIndex] === 'Autoplayed: user action: None'))) continue;
    const rawTitle = row[titleIndex] ?? '';
    const title = format === 'netflix' ? baseTitle(rawTitle) : rawTitle;
    if (title === '') continue;
    const watchedAt = parseDate(row[netflixActivity ? startIndex : dateIndex] ?? '', header[titleIndex] === 'titre');
    const titles = profiles.get(name) ?? new Map<string, ParsedWatchEntry>();
    const key = title.normalize('NFKC').toLowerCase();
    const previous = titles.get(key);
    if (previous === undefined || (watchedAt ?? '') > (previous.watchedAt ?? '')) {
      titles.set(key, { title, rawTitle, watchedAt });
    }
    profiles.set(name, titles);
  }
  return [...profiles].map(([name, entries]) => ({
    name,
    entries: [...entries.values()].sort((first, second) => (second.watchedAt ?? '').localeCompare(first.watchedAt ?? '')),
  }));
}

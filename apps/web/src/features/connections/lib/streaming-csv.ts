/**
 * Parser for streaming-service "viewing history" CSV exports (Netflix, and the
 * near-identical "Title, Date" shape most GDPR exports produce — Prime Video,
 * Disney+, Max, Apple TV). We keep this dependency-free and pure so it is
 * trivially testable and runs entirely client-side (the file never leaves the
 * browser until the user confirms the resolved matches).
 *
 * Netflix rows look like:
 *   "Stranger Things: Stranger Things 4: Chapter One","4/12/22"
 *   "The Gray Man","3/2/23"
 * i.e. a series episode encodes the show as the first `": "`-separated segment,
 * a film is just its title. `baseTitle()` collapses episodes back to the show
 * so we don't try to resolve every single episode as its own title.
 */

export interface ParsedWatchEntry {
  /** Cleaned, de-duplicated title used for catalog resolution. */
  readonly title: string;
  /** The exact raw first-column value (shown to the user for transparency). */
  readonly rawTitle: string;
  /** ISO date (YYYY-MM-DD) of the most recent view, or null if unparseable. */
  readonly watchedAt: string | null;
}

// Segments that mark a Netflix episode suffix, across FR/EN exports.
const EPISODE_SEGMENT = /^(season|saison|part|partie|chapter|chapitre|episode|épisode|volume|book|livre|limited series|miniseries|series|série|collection)\b/i;

/** Split one CSV line into fields, honouring double-quoted values. */
function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      fields.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields.map((field) => field.trim());
}

/**
 * Collapse a Netflix episode title to the show it belongs to. A film title is
 * returned unchanged — including titles that legitimately contain a colon
 * (e.g. "Mission: Impossible"), because we only trim when a later segment is
 * recognisably a season/episode marker.
 */
export function baseTitle(rawTitle: string): string {
  const segments = rawTitle.split(': ');
  if (segments.length <= 1) return rawTitle.trim();
  const first = (segments[0] ?? '').trim();
  const hasEpisodeMarker = segments.slice(1).some((segment) => EPISODE_SEGMENT.test(segment.trim()));
  return hasEpisodeMarker && first.length > 0 ? first : rawTitle.trim();
}

/** Parse a US/ISO-ish date string to `YYYY-MM-DD`, or null. */
function parseDate(value: string | undefined): string | null {
  if (value === undefined || value.trim() === '') return null;
  const raw = value.trim();
  // ISO (YYYY-MM-DD…) — take the date part directly.
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // Netflix M/D/YY or M/D/YYYY (also tolerates D/M with the same shape).
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(raw);
  if (slash) {
    const month = (slash[1] ?? '').padStart(2, '0');
    const day = (slash[2] ?? '').padStart(2, '0');
    let year = slash[3] ?? '';
    if (year.length === 2) year = `20${year}`;
    return `${year}-${month}-${day}`;
  }
  return null;
}

function looksLikeHeader(fields: string[]): boolean {
  const first = (fields[0] ?? '').trim().toLowerCase();
  // A lone "Title"/"Titre"/"Nom" column, or a "Title … Date" style header row.
  if (first === 'title' || first === 'titre' || first === 'nom') return true;
  const joined = fields.join(' ').toLowerCase();
  return /\b(title|titre|nom)\b/.test(joined) && /\b(date|day)\b/.test(joined);
}

/**
 * Parse a viewing-history CSV into de-duplicated, resolvable entries. Episodes
 * of the same series collapse to a single entry keyed by the show title, keeping
 * the most recent view date. Result is sorted most-recent first.
 */
export function parseWatchHistoryCsv(text: string): ParsedWatchEntry[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0) return [];

  const firstFields = splitCsvLine(lines[0] ?? '');
  const startIndex = looksLikeHeader(firstFields) ? 1 : 0;

  const byTitle = new Map<string, ParsedWatchEntry>();
  for (let i = startIndex; i < lines.length; i += 1) {
    const fields = splitCsvLine(lines[i] ?? '');
    const rawTitle = (fields[0] ?? '').trim();
    if (rawTitle === '') continue;
    const title = baseTitle(rawTitle);
    if (title === '') continue;
    const watchedAt = parseDate(fields[1]);

    const key = title.toLowerCase();
    const existing = byTitle.get(key);
    if (existing === undefined) {
      byTitle.set(key, { title, rawTitle, watchedAt });
    } else if (watchedAt !== null && (existing.watchedAt === null || watchedAt > existing.watchedAt)) {
      // Keep the show's most recent view date.
      byTitle.set(key, { ...existing, watchedAt });
    }
  }

  return [...byTitle.values()].sort((a, b) => (b.watchedAt ?? '').localeCompare(a.watchedAt ?? ''));
}

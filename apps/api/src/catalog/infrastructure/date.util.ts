/**
 * TMDB dates are plain `YYYY-MM-DD` strings; several cache adapters map them
 * to `Date | null` for Prisma. Guards against `new Date(value)` producing an
 * `Invalid Date` (e.g. a malformed non-ISO string) — an `Invalid Date` would
 * otherwise be written to Postgres as-is rather than being rejected, silently
 * corrupting the cached row. Degrades to `null`, the same "unknown value"
 * these fields already use for a genuinely absent date.
 */
export function toDate(value: string | null): Date | null {
  if (value === null) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

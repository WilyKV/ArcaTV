/**
 * `YYYY-MM-DD` — the wire shape `nextEpisodeSummarySchema.airDate` expects.
 *
 * review point 7 (UTC-midnight invariant): `.toISOString().slice(0, 10)`
 * only reproduces the correct calendar date if `value` is already at
 * UTC midnight — a `Date` at, say, 20:00 UTC on the 14th would render as
 * the 15th in a positive-offset local time zone, but `.toISOString()` (always
 * UTC) still slices out "the 14th" here, which is what matters: this
 * function's ONLY input is `Episode.airDate`, a Postgres `@db.Date` column
 * (prisma/schema.prisma) — a date with no time-of-day or zone at all. Prisma
 * always reads a `@db.Date` value back as a JS `Date` at UTC midnight of
 * that calendar day, and the only write path (catalog's own
 * `toDate()`/`toDateOnlyString()` pair, catalog/infrastructure/date.util.ts)
 * parses TMDB's plain `YYYY-MM-DD` strings with `new Date(value)`, which
 * likewise lands on UTC midnight — so the invariant holds end-to-end and
 * `.toISOString().slice(0, 10)` never mis-renders by a day. This function
 * must never be handed a `Date` from any other source (e.g. a client
 * timestamp, or `new Date()`/`clock.now()`) without re-checking that
 * invariant still holds.
 */
export function toDateOnlyString(value: Date | null): string | null {
  return value === null ? null : value.toISOString().slice(0, 10);
}
